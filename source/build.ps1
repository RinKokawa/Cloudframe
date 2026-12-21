$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    npm ci --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'npm ci failed' }
    npm run build
    if ($LASTEXITCODE) { throw 'Frontend build failed' }
    cargo build --locked --manifest-path src-tauri/Cargo.toml --release
    if ($LASTEXITCODE) { throw 'Native build failed' }
    Copy-Item -LiteralPath src-tauri/target/release/yunframe.exe -Destination ../Yunframe.exe
} finally { Pop-Location }