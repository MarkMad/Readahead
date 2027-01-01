use super::*;
use crate::sync::{
    engine::run,
    tests::{add_book, block_on, device, edited, highlight, highlights},
};
use std::{
    collections::BTreeMap,
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::Instant,
};

#[derive(Clone)]
struct File {
    name: String,
    mime: String,
    parent: String,
    data: Vec<u8>,
}

/// As much of Google Drive as the app uses, kept in memory.
#[derive(Default)]
struct Google {
    files: Mutex<BTreeMap<String, File>>,
    sessions: Mutex<BTreeMap<String, (Option<String>, serde_json::Value)>>,
    /// Each request, as "GET /files".
    log: Mutex<Vec<String>>,
    next: AtomicUsize,
    /// How long it takes to answer.
    delay: Duration,
    /// Turn away this many requests as too many at once.
    busy: AtomicUsize,
    /// How many access tokens were given. Only the last one is taken.
    tokens: AtomicUsize,
    at_once: AtomicUsize,
    most_at_once: AtomicUsize,
}

impl Google {
    fn start(self) -> (Arc<Self>, String) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
        let google = Arc::new(self);
        let (shared, base) = (google.clone(), address.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (google, base) = (shared.clone(), base.clone());
                std::thread::spawn(move || while google.answer(&stream, &base).is_some() {});
            }
        });
        (google, address)
    }

    fn answer(&self, mut stream: &TcpStream, base: &str) -> Option<()> {
        let mut reader = BufReader::new(stream);
        let mut line = String::new();
        reader.read_line(&mut line).ok().filter(|n| *n > 0)?;
        let mut words = line.split_whitespace();
        let (method, target) = (words.next()?.to_string(), words.next()?.to_string());
        let mut headers = BTreeMap::new();
        loop {
            let mut line = String::new();
            reader.read_line(&mut line).ok()?;
            let Some((name, value)) = line.trim().split_once(':') else { break };
            headers.insert(name.to_ascii_lowercase(), value.trim().to_string());
        }
        let mut body = vec![0; headers.get("content-length").and_then(|l| l.parse().ok()).unwrap_or(0)];
        reader.read_exact(&mut body).ok()?;
        let url = reqwest::Url::parse(&format!("http://x{target}")).ok()?;
        self.log.lock().unwrap().push(format!("{method} {}", url.path()));
        let now = self.at_once.fetch_add(1, Ordering::SeqCst) + 1;
        self.most_at_once.fetch_max(now, Ordering::SeqCst);
        std::thread::sleep(self.delay);
        let (status, extra, body) = self.reply(&method, &url, &headers, body, base);
        self.at_once.fetch_sub(1, Ordering::SeqCst);
        let head = format!("HTTP/1.1 {status} x\r\nContent-Length: {}\r\n{extra}\r\n", body.len());
        stream.write_all(head.as_bytes()).ok()?;
        stream.write_all(&body).ok()
    }

    fn put(&self, id: Option<String>, about: &serde_json::Value, data: Vec<u8>) -> Vec<u8> {
        let mut files = self.files.lock().unwrap();
        let id = id.unwrap_or_else(|| format!("id{}", self.next.fetch_add(1, Ordering::SeqCst)));
        match files.get_mut(&id) {
            Some(f) => f.data = data,
            None => {
                let text = |v: &serde_json::Value| v.as_str().unwrap_or_default().to_string();
                let file = File { name: text(&about["name"]), mime: text(&about["mimeType"]), parent: text(&about["parents"][0]), data };
                files.insert(id.clone(), file);
            }
        }
        serde_json::to_vec(&serde_json::json!({ "id": id })).unwrap()
    }

    fn reply(&self, method: &str, url: &reqwest::Url, headers: &BTreeMap<String, String>, body: Vec<u8>, base: &str) -> (u16, String, Vec<u8>) {
        let json = |v: serde_json::Value| (200, String::new(), serde_json::to_vec(&v).unwrap());
        let path = url.path();
        let query: BTreeMap<String, String> = url.query_pairs().into_owned().collect();
        if path == "/token" {
            let n = self.tokens.fetch_add(1, Ordering::SeqCst) + 1;
            return json(serde_json::json!({ "access_token": format!("t{n}"), "expires_in": 3600 }));
        }
        if headers.get("authorization") != Some(&format!("Bearer t{}", self.tokens.load(Ordering::SeqCst))) {
            return (401, String::new(), b"{}".to_vec());
        }
        if self.take_busy() {
            return (403, String::new(), br#"{"error":{"message":"Slow down","errors":[{"reason":"userRateLimitExceeded"}]}}"#.to_vec());
        }
        let id = path.rsplit('/').next().unwrap_or_default().to_string();
        match (method, path.split('/').nth(1).unwrap_or_default()) {
            ("GET", "files") if id != "files" => match self.files.lock().unwrap().get(&id) {
                Some(f) => (200, String::new(), f.data.clone()),
                None => (404, String::new(), vec![]),
            },
            ("GET", _) => {
                let q = query["q"].clone();
                let quoted = |before: &str, after: &str| {
                    let to = q.find(after)?;
                    let from = q[..to].rfind(before)? + before.len();
                    Some(q[from..to].to_string())
                };
                let (name, parent) = (quoted("name = '", "' and "), quoted("'", "' in parents"));
                let (only, no) = (q.contains("mimeType = "), q.contains("mimeType != "));
                let from: usize = query.get("pageToken").map_or(0, |p| p.parse().unwrap());
                let size: usize = query.get("pageSize").map_or(100, |p| p.parse().unwrap());
                let files = self.files.lock().unwrap();
                let mut all: Vec<_> = files
                    .iter()
                    .filter(|(_, f)| {
                        name.as_ref().is_none_or(|n| *n == f.name)
                            && parent.as_ref().is_none_or(|p| *p == f.parent)
                            && (!only || f.mime == FOLDER_MIME)
                            && (!no || f.mime != FOLDER_MIME)
                    })
                    .collect();
                all.sort_by_key(|(id, _)| id[2..].parse::<usize>().unwrap());
                let page: Vec<_> = all
                    .iter()
                    .skip(from)
                    .take(size)
                    .map(|(id, f)| serde_json::json!({ "id": id, "name": f.name, "mimeType": f.mime, "parents": [f.parent], "size": f.data.len().to_string() }))
                    .collect();
                let mut answer = serde_json::json!({ "files": page });
                if from + size < all.len() {
                    answer["nextPageToken"] = (from + size).to_string().into();
                }
                json(answer)
            }
            ("POST", "files") => (200, String::new(), self.put(None, &serde_json::from_slice(&body).unwrap(), vec![])),
            ("POST" | "PATCH", "upload") => {
                let id = (method == "PATCH").then_some(id);
                if query["uploadType"] == "resumable" {
                    let session = format!("s{}", self.next.fetch_add(1, Ordering::SeqCst));
                    self.sessions.lock().unwrap().insert(session.clone(), (id, serde_json::from_slice(&body).unwrap()));
                    return (200, format!("Location: {base}/session/{session}\r\n"), vec![]);
                }
                let mark = format!("--{}", headers["content-type"].split("boundary=").nth(1).unwrap());
                let find = |what: &[u8], from: usize| body[from..].windows(what.len()).position(|w| w == what).unwrap() + from;
                let about = find(b"\r\n\r\n", 0) + 4;
                let second = find(mark.as_bytes(), about);
                let data = find(b"\r\n\r\n", second) + 4;
                let end = body.len() - format!("\r\n{mark}--").len();
                assert!(body[end..].starts_with(format!("\r\n{mark}--").as_bytes()));
                (200, String::new(), self.put(id, &serde_json::from_slice(&body[about..second - 2]).unwrap(), body[data..end].to_vec()))
            }
            ("PUT", "session") => {
                let (id, about) = self.sessions.lock().unwrap().remove(&id).unwrap();
                (200, String::new(), self.put(id, &about, body))
            }
            ("DELETE", _) => {
                let gone = self.files.lock().unwrap().remove(&id).is_some();
                (if gone { 204 } else { 404 }, String::new(), vec![])
            }
            _ => (400, String::new(), vec![]),
        }
    }

    fn take_busy(&self) -> bool {
        let busy = self.busy.load(Ordering::SeqCst) > 0;
        if busy {
            self.busy.fetch_sub(1, Ordering::SeqCst);
        }
        busy
    }
    fn names(&self, folder: &str) -> Vec<String> {
        let files = self.files.lock().unwrap();
        let mut all: Vec<String> = files.values().filter(|f| files.get(&f.parent).is_some_and(|p| p.name == folder)).map(|f| f.name.clone()).collect();
        all.sort();
        all
    }
    fn requests(&self) -> Vec<String> {
        std::mem::take(&mut *self.log.lock().unwrap())
    }
}

fn give_covers(lib: &crate::library::Library) {
    let db = lib.db().unwrap();
    let ids: Vec<String> = db.prepare("SELECT id FROM books").unwrap().query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect();
    for id in ids {
        std::fs::write(lib.root.join("covers").join(format!("{id}.jpg")), format!("cover of {id}")).unwrap();
        db.execute("UPDATE books SET cover = id || '.jpg' WHERE id = ?1", [&id]).unwrap();
    }
}

#[test]
fn two_devices_sync_through_drive() {
    let (google, address) = Google { delay: Duration::from_millis(5), ..Default::default() }.start();
    let (a, b) = (device("drive-a"), device("drive-b"));
    for i in 0..9 {
        add_book(&a, &format!("{i:08x}-book"));
    }
    give_covers(&a);
    // Larger than what goes up in one request.
    let large: Vec<u8> = (0..SMALL + 9).map(|n| (n % 251) as u8).collect();
    std::fs::write(a.book_file("00000003-book", "epub"), &large).unwrap();
    highlight(&a, "00000001-book", "c1");
    let (to_a, to_b) = (Drive::at(&address, "a"), Drive::at(&address, "b"));
    assert_eq!(block_on(run(&a, &to_a)).unwrap().books_uploaded, 9);
    assert!((2..=4).contains(&google.most_at_once.load(Ordering::SeqCst)), "several at once, and not too many");
    assert_eq!((google.names("books").len(), google.names("covers").len()), (9, 9));
    let folders = google.files.lock().unwrap().values().filter(|f| f.mime == FOLDER_MIME).count();
    assert_eq!(folders, 3, "uploads that go on together do not make a folder each");

    assert_eq!(block_on(run(&b, &to_b)).unwrap().books_downloaded, 9);
    assert_eq!(std::fs::read(b.book_file("00000003-book", "epub")).unwrap(), large);
    assert_eq!(std::fs::read(b.book_file("00000008-book", "epub")).unwrap(), b"contents of 00000008-book");
    assert_eq!(std::fs::read(b.root.join("covers/00000002-book.jpg")).unwrap(), b"cover of 00000002-book");
    assert_eq!(highlights(&b, "00000001-book"), ["c1"]);

    // Back the other way, with the same connection: what it knew of the place before is asked for again.
    highlight(&b, "00000001-book", "c2");
    add_book(&b, "0000000a-book");
    edited(&b, "00000004-book");
    block_on(run(&b, &to_b)).unwrap();
    assert_eq!(block_on(run(&a, &to_a)).unwrap().books_downloaded, 1);
    assert_eq!(highlights(&a, "00000001-book"), ["c1", "c2"]);
    // A removal goes to the place and to the other device.
    a.remove("00000005-book", crate::library::Removal::Everywhere).unwrap();
    block_on(run(&a, &to_a)).unwrap();
    assert_eq!((google.names("books").len(), google.names("covers").len()), (9, 8));
    assert_eq!(block_on(run(&b, &to_b)).unwrap().books_removed, 1);
    let mut names: Vec<_> = google.files.lock().unwrap().values().map(|f| (f.parent.clone(), f.name.clone())).collect();
    let all = names.len();
    names.sort();
    names.dedup();
    assert_eq!(names.len(), all, "nothing is there twice");
}

#[test]
fn nothing_new_takes_few_requests() {
    let (google, address) = Google::default().start();
    let a = device("drive-few");
    add_book(&a, "novel");
    block_on(run(&a, &Drive::at(&address, "few"))).unwrap();
    google.requests();
    block_on(run(&a, &Drive::at(&address, "few"))).unwrap();
    let asked = google.requests();
    assert!(asked.len() <= 5, "the list, and the documents: {asked:?}");
    assert!(!asked.iter().any(|r| r.contains("token")), "the sign-in is kept: {asked:?}");
}

#[test]
fn a_busy_google_is_waited_for_and_an_old_sign_in_renewed() {
    let (google, address) = Google::default().start();
    let a = device("drive-busy");
    add_book(&a, "novel");
    google.busy.store(2, Ordering::SeqCst);
    block_on(run(&a, &Drive::at(&address, "busy"))).unwrap();
    assert_eq!(google.names("books").len(), 1);
    // The token that is kept is no longer taken.
    google.tokens.fetch_add(1, Ordering::SeqCst);
    highlight(&a, "novel", "c1");
    assert!(block_on(run(&a, &Drive::at(&address, "busy"))).unwrap().uploaded);
}

#[test]
fn a_list_of_many_pages_is_read_to_the_end() {
    let (google, address) = Google::default().start();
    let a = device("drive-pages");
    add_book(&a, "novel");
    block_on(run(&a, &Drive::at(&address, "pages"))).unwrap();
    let books = google.files.lock().unwrap().iter().find(|(_, f)| f.name == "books").unwrap().0.clone();
    for i in 0..2100 {
        google.put(None, &serde_json::json!({ "name": format!("Other [{i:08}].epub"), "parents": [books] }), vec![1]);
    }
    let drive = Drive::at(&address, "pages");
    assert_eq!(block_on(drive.list_area(Area::Books)).unwrap().len(), 2101);
    assert_eq!(block_on(drive.size_of(Area::Books, "Other [00002099].epub")), Some(1));
}

/// cargo test drive_speed -- --ignored --nocapture
#[test]
#[ignore = "takes a while, and only tells how long"]
fn drive_speed() {
    let (google, address) = Google { delay: Duration::from_millis(150), ..Default::default() }.start();
    let (a, b) = (device("speed-a"), device("speed-b"));
    for i in 0..40 {
        add_book(&a, &format!("{i:08x}-book"));
        std::fs::write(a.book_file(&format!("{i:08x}-book"), "epub"), vec![7u8; 400_000]).unwrap();
    }
    give_covers(&a);
    for (what, lib) in [("40 books up", &a), ("40 books down", &b), ("nothing new", &a), ("nothing new, again", &a)] {
        google.requests();
        let at = Instant::now();
        block_on(run(lib, &Drive::at(&address, "r"))).unwrap();
        println!("{what}: {:.1} s, {} requests", at.elapsed().as_secs_f64(), google.requests().len());
    }
    highlight(&a, "00000001-book", "c1");
    google.requests();
    let at = Instant::now();
    block_on(run(&a, &Drive::at(&address, "r"))).unwrap();
    println!("one highlight: {:.1} s, {} requests", at.elapsed().as_secs_f64(), google.requests().len());
}
