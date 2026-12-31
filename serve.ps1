param([string]$Root, [int]$Port = 8080)
$mime = @{ ".html"="text/html"; ".js"="text/javascript"; ".json"="application/json"; ".png"="image/png"; ".webp"="image/webp"; ".jpg"="image/jpeg"; ".ogg"="audio/ogg"; ".ttf"="font/ttf"; ".woff2"="font/woff2"; ".txt"="text/plain"; ".css"="text/css"; ".svg"="image/svg+xml" }
$l = New-Object System.Net.HttpListener; $l.Prefixes.Add("http://localhost:$Port/"); $l.Start()
Write-Host "STAR FURY is running at http://localhost:$Port/  (close this window to stop)"
while ($l.IsListening) {
  $c = $l.GetContext(); $p = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/'); if ($p -eq "") { $p = "index.html" }
  $f = Join-Path $Root $p
  if ((Test-Path $f -PathType Leaf) -and ((Resolve-Path $f).Path.StartsWith((Resolve-Path $Root).Path))) {
    $b = [IO.File]::ReadAllBytes($f); $e = [IO.Path]::GetExtension($f).ToLower()
    $c.Response.ContentType = $(if ($mime.ContainsKey($e)) { $mime[$e] } else { "application/octet-stream" }); $c.Response.ContentLength64 = $b.Length; $c.Response.OutputStream.Write($b, 0, $b.Length)
  } else { $c.Response.StatusCode = 404 }
  $c.Response.Close()
}
