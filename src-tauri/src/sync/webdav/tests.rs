use super::*;
use crate::sync::{
    engine::{run, run_all},
    layout::{STATE_FILE, VERSION_FILE},
    tests::{add_book, block_on, device, edited, highlight, highlights},
};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    collections::BTreeMap,
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    sync::Arc,
};

/// A small WebDAV server. It keeps what it is sent in memory, writing as the bytes arrive, like many real ones.
#[derive(Default)]
struct Server {
    /// By path: folders end in "/" and hold nothing.
    files: Mutex<BTreeMap<String, Vec<u8>>>,
    /// Each request, as "PUT /dav/x", with a "*" at the end if it came with a password.
    log: Mutex<Vec<String>>,
    login: Option<(&'static str, &'static str)>,
    no_rename: bool,
    /// Everything is sent on to this address.
    redirect: Option<String>,
    /// Lose the connection half-way through uploads.
    cut: AtomicBool,
}

impl Server {
    fn start(self) -> (Arc<Self>, String) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://127.0.0.1:{}/dav/", listener.local_addr().unwrap().port());
        self.files.lock().unwrap().insert("/dav/".into(), vec![]);
        let server = Arc::new(self);
        let shared = server.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let server = shared.clone();
                std::thread::spawn(move || server.answer(stream));
            }
        });
        (server, address)
    }

    fn answer(&self, mut stream: TcpStream) -> Option<()> {
        let mut reader = BufReader::new(stream.try_clone().ok()?);
        let mut line = String::new();
        reader.read_line(&mut line).ok()?;
        let mut words = line.split_whitespace();
        let (method, raw) = (words.next()?.to_string(), words.next()?.to_string());
        let mut headers = BTreeMap::new();
        loop {
            let mut line = String::new();
            reader.read_line(&mut line).ok()?;
            let Some((name, value)) = line.trim().split_once(':') else { break };
            headers.insert(name.to_ascii_lowercase(), value.trim().to_string());
        }
        let length: usize = headers.get("content-length").and_then(|l| l.parse().ok()).unwrap_or(0);
        let path = percent_decode_str(&raw).decode_utf8().ok()?.into_owned();
        let signed = headers.get("authorization");
        self.log.lock().unwrap().push(format!("{method} {path}{}", if signed.is_some() { "*" } else { "" }));

        let mut body = vec![0; length];
        if method == "PUT" && self.cut.load(Ordering::SeqCst) {
            body.truncate(length / 2);
            reader.read_exact(&mut body).ok()?;
            self.files.lock().unwrap().insert(path, body);
            return None;
        }
        reader.read_exact(&mut body).ok()?;
        let (status, extra, body) = self.reply(&method, &raw, path, &headers, signed, body);
        let head = format!("HTTP/1.1 {status} x\r\nContent-Length: {}\r\nConnection: close\r\n{extra}\r\n", body.len());
        stream.write_all(head.as_bytes()).ok()?;
        stream.write_all(&body).ok()
    }

    fn reply(
        &self,
        method: &str,
        raw: &str,
        path: String,
        headers: &BTreeMap<String, String>,
        signed: Option<&String>,
        body: Vec<u8>,
    ) -> (u16, String, Vec<u8>) {
        let plain = |status: u16| (status, String::new(), vec![]);
        if raw.contains(['[', ']', '"', ' ']) {
            return plain(400);
        }
        if let Some(to) = &self.redirect {
            return (301, format!("Location: {to}\r\n"), vec![]);
        }
        if let Some((user, password)) = self.login {
            if signed != Some(&format!("Basic {}", STANDARD.encode(format!("{user}:{password}")))) {
                return (401, "WWW-Authenticate: Basic realm=\"x\"\r\n".into(), vec![]);
            }
        }
        let mut files = self.files.lock().unwrap();
        let parent = |path: &str| path[..=path.trim_end_matches('/').rfind('/').unwrap_or(0)].to_string();
        match method {
            "PROPFIND" => {
                if !files.contains_key(&path) {
                    return plain(404);
                }
                let deep = headers.get("depth").is_some_and(|d| d == "1");
                let entries: String = files
                    .keys()
                    .filter(|k| **k == path || (deep && k.len() > path.len() && parent(k) == path))
                    .map(|k| {
                        let href: Vec<String> = k.split('/').map(|s| utf8_percent_encode(s, ESCAPED).to_string()).collect();
                        let kind = if k.ends_with('/') { "<D:collection/>" } else { "" };
                        format!(
                            "<D:response><D:href>{}</D:href><D:propstat><D:prop><D:resourcetype>{kind}</D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>",
                            href.join("/")
                        )
                    })
                    .collect();
                let xml = format!("<?xml version=\"1.0\"?>\n<D:multistatus xmlns:D=\"DAV:\">{entries}</D:multistatus>");
                (207, String::new(), xml.into_bytes())
            }
            "GET" => files.get(&path).map_or_else(|| plain(404), |b| (200, String::new(), b.clone())),
            "PUT" | "MKCOL" if !files.contains_key(&parent(&path)) => plain(409),
            "MKCOL" if files.contains_key(&path) => plain(405),
            "PUT" | "MKCOL" => {
                files.insert(path, body);
                plain(201)
            }
            "MOVE" if self.no_rename => plain(502),
            "MOVE" => {
                let to = Url::parse(&headers["destination"]).unwrap();
                let to = percent_decode_str(to.path()).decode_utf8().unwrap().into_owned();
                let Some(data) = files.remove(&path) else { return plain(404) };
                plain(if files.insert(to, data).is_some() { 204 } else { 201 })
            }
            "DELETE" => plain(if files.remove(&path).is_some() { 204 } else { 404 }),
            _ => plain(405),
        }
    }

    /// What is in the app's folder, by path below it.
    fn stored(&self) -> Vec<String> {
        let root = format!("/dav/{FOLDER_NAME}/");
        self.files.lock().unwrap().keys().filter_map(|k| k.strip_prefix(&root)).filter(|k| !k.is_empty()).map(str::to_string).collect()
    }

    fn file(&self, name: &str) -> Vec<u8> {
        self.files.lock().unwrap()[&format!("/dav/{FOLDER_NAME}/{name}")].clone()
    }
}

fn dav(address: &str, id: &str) -> Dav {
    Dav::new(&parse_address(address).unwrap(), "me", "pässword", id)
}

const LOGIN: Option<(&str, &str)> = Some(("me", "pässword"));

#[test]
fn an_address_is_taken_as_people_type_it() {
    let whole = |text: &str| parse_address(text).map(|u| u.to_string());
    assert_eq!(whole(" cloud.example.com/dav ").unwrap(), "https://cloud.example.com/dav/");
    assert_eq!(whole("http://nas:5005").unwrap(), "http://nas:5005/");
    assert_eq!(whole("https://me:secret@x.org/a%20b/?q#f").unwrap(), "https://x.org/a%20b/");
    for bad in ["", "ftp://x.org", "https://", "file:///C:/x"] {
        assert!(whole(bad).is_err(), "{bad}");
    }
}

#[test]
fn the_app_has_its_own_folder_there() {
    let folder = |text: &str| app_folder(&parse_address(text).unwrap()).to_string();
    let name = utf8_percent_encode(FOLDER_NAME, ESCAPED).to_string();
    assert_eq!(folder("https://x.org/dav"), format!("https://x.org/dav/{name}/"));
    // Given the folder itself (copied from the server's own page), it isn't made again inside.
    assert_eq!(folder(&format!("https://x.org/dav/{name}/")), format!("https://x.org/dav/{name}/"));
    let file = below(&parse_address("https://x.org/dav").unwrap(), "books", "Ёж & 100% #1? [a1b2].epub");
    assert_eq!(file.as_str(), "https://x.org/dav/books/%D0%81%D0%B6%20%26%20100%25%20%231%3F%20%5Ba1b2%5D.epub");
}

#[test]
fn lists_from_different_servers_are_read() {
    // Nextcloud: paths, "d:", a missing property. Apache: "D:" beside others. Another: whole addresses, no prefix.
    let nextcloud = r#"<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:response><d:href>/remote.php/dav/files/me/Readahead/books/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response><d:response><d:href>/remote.php/dav/files/me/Readahead/books/%d0%81%d0%b6%20%5ba1b2%5d.epub</d:href><d:propstat><d:prop><d:resourcetype/></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>"#;
    assert_eq!(file_names(nextcloud).unwrap(), ["Ёж [a1b2].epub"]);
    let apache = r#"
<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:" xmlns:ns0="DAV:"><D:response xmlns:lp1="DAV:"><D:href>/dav/covers</D:href><D:propstat><D:prop><lp1:resourcetype><D:collection/></lp1:resourcetype></D:prop></D:propstat></D:response>
<D:response xmlns:lp1="DAV:"><D:href> /dav/covers/a.jpg </D:href><D:propstat><D:prop><lp1:resourcetype/></D:prop></D:propstat></D:response>
<D:response><D:href>/dav/covers/upload-x.tmp</D:href></D:response></D:multistatus>"#;
    assert_eq!(file_names(apache).unwrap(), ["a.jpg"]);
    let whole = r#"<multistatus xmlns="DAV:"><response><href>https://x.org/dav/T%20[b].epub</href></response></multistatus>"#;
    assert_eq!(file_names(whole).unwrap(), ["T [b].epub"]);
    assert_eq!(file_names(r#"<multistatus xmlns="DAV:"/>"#).unwrap(), Vec::<String>::new());
    // A sign-in page is not an empty folder.
    assert!(file_names("<html><body>Sign in</body></html>").is_err());
    assert!(file_names("Sign in").is_err());
}

#[test]
fn two_devices_sync_through_a_server() {
    let (server, address) = Server { login: LOGIN, ..Default::default() }.start();
    let (a, b) = (device("dav-a"), device("dav-b"));
    add_book(&a, "book");
    a.db().unwrap().execute("UPDATE books SET title = 'Ёж & 100% #1?', author = 'Author', meta_at = 5", []).unwrap();
    highlight(&a, "book", "one");
    a.change_cover("book", "png", b"a picture").unwrap();
    block_on(async {
        assert_eq!(connect(&address, "me", "pässword").await.unwrap().as_str(), address);
        assert_eq!(server.stored(), Vec::<String>::new(), "only the folder so far");
        assert_eq!(run(&a, &dav(&address, "a")).await.unwrap().problem, None);
        assert_eq!(run(&b, &dav(&address, "b")).await.unwrap().problem, None);
    });
    assert_eq!(std::fs::read(b.book_file("book", "epub")).unwrap(), b"contents of book");
    assert_eq!(highlights(&b, "book"), ["one"]);
    let stored = server.stored();
    assert!(stored.contains(&"books/Ёж & 100% #1 - Author [book].epub".to_string()), "{stored:?}");
    assert!(!stored.iter().any(|n| n.ends_with(".tmp")), "{stored:?}");
    assert_eq!(server.file(VERSION_FILE), b"v2\n");

    // An edit goes the other way, and nothing is sent when nothing is new.
    b.replace_file("book", b"edited on b").unwrap();
    block_on(async {
        run(&b, &dav(&address, "b")).await.unwrap();
        run(&a, &dav(&address, "a")).await.unwrap();
        assert_eq!(edited(&a, "book"), b"edited on b");
        run(&a, &dav(&address, "a")).await.unwrap();
        server.log.lock().unwrap().clear();
        assert!(!run(&a, &dav(&address, "a")).await.unwrap().uploaded);
    });
    let log = server.log.lock().unwrap().clone();
    assert!(log.iter().all(|l| l.starts_with("GET ") || l.starts_with("PROPFIND ")), "{log:?}");

    // Removed everywhere: gone from the server.
    a.remove("book", crate::library::Removal::Everywhere).unwrap();
    block_on(async {
        run(&a, &dav(&address, "a")).await.unwrap();
        run(&b, &dav(&address, "b")).await.unwrap();
    });
    assert!(!b.book_file("book", "epub").exists());
    assert!(server.stored().iter().all(|n| n.ends_with('/') || !n.contains('/')), "{:?}", server.stored());
}

#[test]
fn several_books_at_once_do_not_mix() {
    let (server, address) = Server::default().start();
    let (a, b) = (device("dav-many-a"), device("dav-many-b"));
    for i in 0..12 {
        add_book(&a, &format!("{i:08x}-book"));
        // Of different lengths, so that one written into another shows.
        std::fs::write(a.book_file(&format!("{i:08x}-book"), "epub"), vec![i as u8; 90_000 * (12 - i)]).unwrap();
    }
    assert_eq!(block_on(run(&a, &dav(&address, "a"))).unwrap().books_uploaded, 12);
    assert_eq!(block_on(run(&b, &dav(&address, "b"))).unwrap().books_downloaded, 12);
    for i in 0..12 {
        let id = format!("{i:08x}-book");
        assert!(std::fs::read(b.book_file(&id, "epub")).unwrap() == vec![i as u8; 90_000 * (12 - i)], "{id}");
    }
    assert!(!server.stored().iter().any(|n| n.ends_with(".tmp")), "{:?}", server.stored());
}

#[test]
fn a_server_that_cannot_rename_still_works() {
    let (server, address) = Server { no_rename: true, ..Default::default() }.start();
    let (a, b) = (device("dav-plain-a"), device("dav-plain-b"));
    add_book(&a, "book");
    block_on(async {
        connect(&address, "", "").await.unwrap();
        assert_eq!(run(&a, &dav(&address, "a")).await.unwrap().problem, None);
        run(&b, &dav(&address, "b")).await.unwrap();
    });
    assert_eq!(std::fs::read(b.book_file("book", "epub")).unwrap(), b"contents of book");
    assert!(!server.stored().iter().any(|n| n.ends_with(".tmp")));
    let log = server.log.lock().unwrap().join("\n");
    assert_eq!(log.matches("MOVE ").count(), 1, "asked once per sync, not for each file");
}

#[test]
fn a_lost_connection_leaves_the_synced_file_whole() {
    let (server, address) = Server::default().start();
    let a = device("dav-cut");
    add_book(&a, "book");
    block_on(async {
        connect(&address, "", "").await.unwrap();
        run(&a, &dav(&address, "a")).await.unwrap();
        let before = server.file(STATE_FILE);
        highlight(&a, "book", "new");
        server.cut.store(true, Ordering::SeqCst);
        assert!(run(&a, &dav(&address, "a")).await.is_err());
        assert_eq!(server.file(STATE_FILE), before);
        // The next sync gets it there, and takes the place of the half that was left.
        server.cut.store(false, Ordering::SeqCst);
        run(&a, &dav(&address, "a")).await.unwrap();
        assert_ne!(server.file(STATE_FILE), before);
        assert!(!server.stored().iter().any(|n| n.ends_with(".tmp")));
    });
}

#[test]
fn connecting_says_what_is_wrong() {
    let (server, address) = Server { login: LOGIN, ..Default::default() }.start();
    block_on(async {
        let wrong = connect(&address, "me", "wrong").await.unwrap_err();
        assert!(wrong.contains("username and password"), "{wrong}");
        let missing = connect(&format!("{address}nowhere"), "me", "pässword").await.unwrap_err();
        assert!(missing.contains("no folder at this address"), "{missing}");
        assert!(connect("http://127.0.0.1:1/dav", "", "").await.unwrap_err().contains("Could not reach"));
    });
    assert_eq!(server.stored(), Vec::<String>::new());
    assert_eq!(server.files.lock().unwrap().len(), 1, "nothing was made");
}

#[test]
fn a_redirect_is_followed_when_connecting_only_and_never_with_the_password() {
    let (real, address) = Server { login: LOGIN, ..Default::default() }.start();
    let (moved, old) = Server { redirect: Some(address.clone()), ..Default::default() }.start();
    let (_, elsewhere) = Server { redirect: Some("http://other.example/dav/".into()), ..Default::default() }.start();
    let a = device("dav-moved");
    block_on(async {
        // The address kept is the one it leads to.
        assert_eq!(connect(&old, "me", "pässword").await.unwrap().as_str(), address);
        let log = moved.log.lock().unwrap().clone();
        assert!(!log.is_empty() && log.iter().all(|l| !l.ends_with('*')), "{log:?}");
        let refused = connect(&elsewhere, "me", "pässword").await.unwrap_err();
        assert!(refused.contains("http://other.example/dav/"), "{refused}");
        // A server that moves later is a problem to tell, not a sync that seems to work.
        let error = run(&a, &dav(&old, "a")).await.err().unwrap();
        assert!(error.contains("moved to"), "{error}");
    });
    assert_eq!(real.stored(), Vec::<String>::new());
}

/// Against a real server: READAHEAD_TEST_WEBDAV="http://127.0.0.1:8080/ user password" cargo test real_webdav -- --ignored
#[test]
#[ignore = "needs a WebDAV server"]
fn real_webdav_server() {
    let given = std::env::var("READAHEAD_TEST_WEBDAV").expect("READAHEAD_TEST_WEBDAV");
    let mut given = given.split(' ');
    let (address, user, password) = (given.next().unwrap(), given.next().unwrap_or(""), given.next().unwrap_or(""));
    let tag = format!("{:x}", crate::library::now());
    let (a, b) = (device(&format!("real-a-{tag}")), device(&format!("real-b-{tag}")));
    let id = format!("{}{tag}", &tag[tag.len() - 8..]);
    add_book(&a, &id);
    a.db().unwrap().execute("UPDATE books SET title = 'Ёж & 100% #1? + «two»', author = 'A. Ü'", []).unwrap();
    let big: Vec<u8> = (0..20_000_000u32).map(|i| (i * 31 >> 7) as u8).collect();
    std::fs::write(a.book_file(&id, "epub"), &big).unwrap();
    highlight(&a, &id, "one");
    a.change_cover(&id, "png", b"a picture").unwrap();
    block_on(async {
        if !password.is_empty() {
            assert!(connect(address, user, "wrong").await.unwrap_err().contains("username and password"));
        }
        let url = connect(address, user, password).await.unwrap();
        let at = |id: &str| Dav::new(&url, user, password, id);
        assert_eq!(run(&a, &at("a")).await.unwrap().problem, None);
        assert_eq!(run(&b, &at("b")).await.unwrap().problem, None);
        assert!(std::fs::read(b.book_file(&id, "epub")).unwrap() == big);
        assert_eq!(highlights(&b, &id), ["one"]);
        b.replace_file(&id, b"edited on b").unwrap();
        run(&b, &at("b")).await.unwrap();
        run(&a, &at("a")).await.unwrap();
        assert_eq!(edited(&a, &id), b"edited on b");
        let dav = at("a");
        println!("renames: {}", dav.renames.load(Ordering::Relaxed));
        a.remove(&id, crate::library::Removal::Everywhere).unwrap();
        let (_, outcomes) = run_all(&a, &[("dav".into(), &dav)]).await.unwrap();
        assert_eq!(outcomes[0].error, None);
        assert!(dav.renames.load(Ordering::Relaxed), "the server refused to rename");
        for area in [Area::Books, Area::Covers, Area::Edits] {
            assert!(!dav.list_area(area).await.unwrap().iter().any(|n| n.contains(&id[..8])), "{area:?} not emptied");
        }
    });
}
