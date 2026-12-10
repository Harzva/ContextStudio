use serde_json::{json, Value};
use std::io::{self, Read, Write};
use std::process::ExitCode;

mod neighbors;
mod scan;

const INPUT_LIMIT: usize = 64 * 1024 * 1024;

fn dispatch() -> Result<Value, String> {
    let mut args = std::env::args().skip(1);
    let command = args.next().ok_or("expected scan, neighbors or version")?;
    if args.next().is_some() {
        return Err("expected one command and a JSON request on stdin".into());
    }
    if command == "version" || command == "--version" {
        return Ok(
            json!({"v":1, "version":env!("CARGO_PKG_VERSION"), "arch":std::env::consts::ARCH, "os":std::env::consts::OS}),
        );
    }
    if !matches!(command.as_str(), "scan" | "neighbors") {
        return Err("unknown command; expected scan, neighbors or version".into());
    }
    let mut input = Vec::new();
    io::stdin()
        .lock()
        .take(INPUT_LIMIT as u64 + 1)
        .read_to_end(&mut input)
        .map_err(|e| e.to_string())?;
    if input.len() > INPUT_LIMIT {
        return Err("request exceeds 64 MiB".into());
    }
    let request: Value =
        serde_json::from_slice(&input).map_err(|e| format!("invalid JSON: {e}"))?;
    if request.get("v").and_then(Value::as_u64) != Some(1) {
        return Err("expected protocol v: 1".into());
    }
    match command.as_str() {
        "scan" => scan::run(request),
        _ => neighbors::run(request),
    }
}

fn main() -> ExitCode {
    match dispatch() {
        Ok(response) => {
            let mut out = io::BufWriter::new(io::stdout().lock());
            let result = serde_json::to_writer(&mut out, &response)
                .map_err(io::Error::other)
                .and_then(|()| out.write_all(b"\n"))
                .and_then(|()| out.flush());
            if result.is_ok() {
                ExitCode::SUCCESS
            } else {
                ExitCode::FAILURE
            }
        }
        Err(message) => {
            eprintln!("{}", json!({"v":1, "error": message}));
            ExitCode::FAILURE
        }
    }
}
