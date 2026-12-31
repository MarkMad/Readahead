//! Which addresses are on the reader's home network. Android 17 lets an app reach those only with the reader's
//! permission, which the page asks for (homeNetwork.ts) before it connects to one.

use std::{
    net::{IpAddr, Ipv4Addr, Ipv6Addr},
    time::Duration,
};

use reqwest::Url;

/// Names that only a home network's own router, or the device itself, gives out.
const HOME_NAMES: [&str; 6] = [".local", ".lan", ".home", ".internal", ".home.arpa", ".fritz.box"];

fn v4_at_home(ip: Ipv4Addr) -> bool {
    ip.is_private() || ip.is_link_local()
}

fn v6_at_home(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return v4_at_home(v4);
    }
    // fc00::/7, given out at home, and fe80::/10, good for one network only.
    (ip.segments()[0] & 0xfe00) == 0xfc00 || (ip.segments()[0] & 0xffc0) == 0xfe80
}

fn ip_at_home(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => v4_at_home(ip),
        IpAddr::V6(ip) => v6_at_home(ip),
    }
}

/// What the name alone says; None for one that has to be looked up.
fn name_at_home(name: &str) -> Option<bool> {
    let name = name.trim_end_matches('.').to_ascii_lowercase();
    if name == "localhost" || name.ends_with(".localhost") {
        return Some(false);
    }
    (!name.contains('.') || HOME_NAMES.iter().any(|end| name.ends_with(end))).then_some(true)
}

/// Whether `url` is on the home network. An address without "https://" is read as one with it, as typed for WebDAV.
#[tauri::command]
pub async fn at_home(url: String) -> bool {
    let url = url.trim();
    let whole = if url.contains("://") { url.to_string() } else { format!("https://{url}") };
    let Ok(url) = Url::parse(&whole) else { return false };
    let Some(host) = url.host_str() else { return false };
    if let Ok(ip) = host.trim_matches(['[', ']']).parse::<IpAddr>() {
        return ip_at_home(ip);
    }
    if let Some(known) = name_at_home(host) {
        return known;
    }
    // A name of the reader's own may lead home as well. One that is not found in time is not asked about.
    let port = url.port_or_known_default().unwrap_or(443);
    let found = tokio::time::timeout(Duration::from_secs(5), tokio::net::lookup_host((host, port))).await;
    found.is_ok_and(|all| all.is_ok_and(|mut all| all.any(|a| ip_at_home(a.ip()))))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(url: &str) -> bool {
        tauri::async_runtime::block_on(at_home(url.into()))
    }

    #[test]
    fn addresses_at_home() {
        for url in [
            "http://192.168.1.5:8080/opds", "http://10.0.0.2/opds", "http://172.16.0.1", "http://172.31.255.1", "http://169.254.3.4",
            "192.168.1.5:8443/dav", "http://[fd12:3456::1]:8080/opds", "http://[fe80::1]/", "http://[::ffff:192.168.1.5]/",
            "http://calibre.local:8080/opds", "http://NAS/opds", "nas.lan/dav", "https://books.home.arpa/", "http://calibre.local./",
        ] {
            assert!(asked(url), "{url}");
        }
    }

    #[test]
    fn addresses_elsewhere() {
        for url in [
            "http://127.0.0.1:8080", "http://localhost:8080", "http://[::1]/", "https://1.1.1.1/", "http://172.32.0.1", "http://192.169.0.1",
            // Tailscale's, which is a VPN: that takes no permission.
            "http://100.101.102.103:8080", "https://[2606:4700::1111]/", "", "not an address", "file:///etc/hosts",
        ] {
            assert!(!asked(url), "{url}");
        }
    }
}
