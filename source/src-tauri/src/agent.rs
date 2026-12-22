use super::*;
use std::{collections::VecDeque, time::Instant};
use utoipa_swagger_ui::{serve, Config};

pub struct Access {
    mode: String,
    recent: VecDeque<V>,
}
impl Access {
    pub fn mode(&self) -> &str {
        &self.mode
    }
    pub fn mode_off(&self) -> bool {
        self.mode == "off"
    }
    pub fn load(home: &Path) -> R<Self> {
        let f = home.join("agent-access.txt");
        let mode = if f.exists() {
            fs::read_to_string(f)?
        } else {
            "edit".into()
        };
        Ok(Self {
            mode,
            recent: VecDeque::new(),
        })
    }
    pub fn allows(&self, op: &V) -> bool {
        self.mode == "edit" || self.mode == "read" && op["x-agent"]["readOnly"] == true
    }
    pub fn record(&mut self, op: &str, method: &str, status: u16, start: Instant) {
        self.recent.truncate(99);
        self.recent.push_front(json!({"time":std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis(),"operation":op,"method":method,"status":status,"ms":start.elapsed().as_millis()}));
    }
    pub fn settings(&mut self, home: &Path, get: bool, b: &V) -> R<Response> {
        if !get {
            let mode = b["mode"]
                .as_str()
                .filter(|m| matches!(*m, "edit" | "read" | "off"))
                .ok_or("权限无效")?;
            atomic(&home.join("agent-access.txt"), mode)?;
            self.mode = mode.into();
        }
        Ok(ok(json!({"mode":self.mode,"recent":self.recent})))
    }
}
pub fn docs(path: &str) -> R<Option<Response>> {
    let mut r = match path {
        "/openapi.json" => raw(
            "application/json; charset=utf-8",
            contract::document().to_string(),
        ),
        "/llms.txt" => raw(
            "text/plain; charset=utf-8",
            include_str!("../../src/llms.txt"),
        ),
        "/docs" | "/docs/" => raw(
            "text/html; charset=utf-8",
            include_str!("../../src/swagger.html"),
        ),
        "/docs/init.js" => raw(
            "text/javascript; charset=utf-8",
            include_str!("../../src/swagger.js"),
        ),
        "/docs/swagger-ui.css" | "/docs/swagger-ui-bundle.js" => {
            let file = serve(&path[6..], Arc::new(Config::from("/openapi.json")))
                .map_err(|e| e.to_string())?
                .ok_or("Swagger UI 资源缺失")?;
            raw(
                if path.ends_with(".js") {
                    "text/javascript; charset=utf-8"
                } else {
                    "text/css; charset=utf-8"
                },
                file.bytes.into_owned(),
            )
        }
        _ => return Ok(None),
    };
    r.headers_mut().insert("content-security-policy","default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'".parse()?);
    Ok(Some(r))
}
