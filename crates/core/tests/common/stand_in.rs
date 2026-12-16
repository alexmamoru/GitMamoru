//! A stand-in HTTP server on localhost for provider clients: it answers with
//! a function of the request path and the token sent (the `PRIVATE-TOKEN`
//! header, or `Authorization`, without `Bearer`), and keeps what it was asked.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::thread;

/// Status, JSON body and extra headers of a stand-in answer.
pub type Answer = (u16, String, Vec<(&'static str, String)>);

/// Method, path and body of a request seen by the stand-in.
pub type Request = (String, String, String);
/// Address, paths seen, and requests seen.
pub type Stand = (String, Arc<Mutex<Vec<String>>>, Arc<Mutex<Vec<Request>>>);

/// Answers requests with `respond(path, token)` until the test ends; keeps the
/// request lines seen.
pub fn server(respond: fn(&str, &str) -> Answer) -> (String, Arc<Mutex<Vec<String>>>) {
    let (address, seen, _) = server_with_bodies(respond);
    (address, seen)
}

/// The same, also keeping each request's method and body.
pub fn server_with_bodies(respond: fn(&str, &str) -> Answer) -> Stand {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let requests = Arc::new(Mutex::new(Vec::new()));
    let log = Arc::clone(&seen);
    let bodies = Arc::clone(&requests);
    thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut first = String::new();
            reader.read_line(&mut first).unwrap();
            let mut token = String::new();
            let mut length = 0usize;
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                    break;
                }
                let lower = line.to_ascii_lowercase();
                if let Some(value) = lower.strip_prefix("private-token:") {
                    token = line[line.len() - value.len()..].trim().to_owned();
                }
                if let Some(value) = lower.strip_prefix("authorization:") {
                    let value = line[line.len() - value.len()..].trim();
                    token = value.strip_prefix("Bearer ").unwrap_or(value).to_owned();
                }
                if let Some(value) = lower.strip_prefix("content-length:") {
                    length = value.trim().parse().unwrap_or(0);
                }
            }
            let mut body = vec![0; length];
            reader.read_exact(&mut body).unwrap();
            let mut parts = first.split_whitespace();
            let method = parts.next().unwrap_or_default().to_owned();
            let path = parts.next().unwrap_or_default().to_owned();
            log.lock().unwrap().push(path.clone());
            bodies.lock().unwrap().push((method, path.clone(), String::from_utf8_lossy(&body).into_owned()));
            let (status, body, headers) = respond(&path, &token);
            let mut response = format!(
                "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n",
                body.len()
            );
            for (name, value) in headers {
                response.push_str(&format!("{name}: {value}\r\n"));
            }
            response.push_str("\r\n");
            response.push_str(&body);
            let _ = stream.write_all(response.as_bytes());
        }
    });
    (address, seen, requests)
}
