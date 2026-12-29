// Two sites of this machine for the capture test, and an endpoint that takes what it is sent.
//   site A (port A): the page captured. it shows a picture and a stylesheet of site B (which lets
//                    no script of another site read them), a frame of site B, and a picture that
//                    appears only when the page is scrolled to it
//   site B (port B): the other site
//   endpoint (port C): POST /upload_file (a form) -> { is_success, data: { file_id } }; GET /last -> what it took
const http = require('node:http')

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVQYlWP8z8Dwn4EIwDiqkL4KAV0DCAFq0W0bAAAAAElFTkSuQmCC', 'base64')

function siteA(portB) {
  return http.createServer((request, response) => {
    if (request.url.startsWith('/page')) {
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.end(`<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Capture test page 日本語</title>
<link rel="stylesheet" href="http://127.0.0.1:${portB}/style.css">
<style>body { font-family: sans-serif; } .own { color: rgb(1, 2, 3); } .spacer { height: 3000px; }</style>
</head><body>
<h1 class="own">The page of site A</h1>
<p id="made">not yet</p>
<img id="other" src="http://127.0.0.1:${portB}/picture.png" width="8" height="8" alt="picture of site B">
<iframe id="frame" src="http://127.0.0.1:${portB}/frame.html" width="300" height="80"></iframe>
<div class="spacer"></div>
<img id="late" data-src="http://127.0.0.1:${portB}/late.png" width="8" height="8" alt="picture loaded on scroll">
<script>
document.getElementById('made').textContent = 'made by a script of the page'
const late = document.getElementById('late')
new IntersectionObserver((entryList, observer) => {
  if (entryList.some((entry) => entry.isIntersecting)) { late.src = late.dataset.src; observer.disconnect() }
}).observe(late)
</script>
</body></html>`)
      return
    }
    response.statusCode = 404
    response.end('no')
  })
}

function siteB() {
  return http.createServer((request, response) => {
    if (request.url.startsWith('/style.css')) {
      response.setHeader('Content-Type', 'text/css')
      response.end('.own { text-decoration: underline; } h1 { background: rgb(250, 240, 200); }')
      return
    }
    if (request.url.startsWith('/picture.png') || request.url.startsWith('/late.png')) {
      response.setHeader('Content-Type', 'image/png')
      response.end(png)
      return
    }
    if (request.url.startsWith('/frame.html')) {
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.end('<!DOCTYPE html><html><head><title>frame</title></head><body><p id="inside">the words of the frame of site B</p></body></html>')
      return
    }
    response.statusCode = 404
    response.end('no')
  })
}

function endpoint() {
  let last = null
  return http.createServer((request, response) => {
    if (request.method === 'GET' && request.url.startsWith('/last')) {
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify(last))
      return
    }
    const partList = []
    request.on('data', (part) => partList.push(part))
    request.on('end', () => {
      const body = Buffer.concat(partList)
      last = {
        method: request.method, url: request.url, contentType: request.headers['content-type'] ?? '',
        authorization: request.headers.authorization ?? '', sizeByte: body.byteLength, bodyText: body.toString('latin1')
      }
      response.setHeader('Content-Type', 'application/json')
      response.setHeader('Access-Control-Allow-Origin', '*')
      if (request.url.startsWith('/refuse')) {
        response.end(JSON.stringify({ is_success: false, message: 'refused on purpose' }))
        return
      }
      response.end(JSON.stringify({ is_success: true, data: { file_id: 'f123' } }))
    })
  })
}

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
}

async function sitesStart() {
  const serverB = siteB()
  const portB = await listen(serverB)
  const serverA = siteA(portB)
  const portA = await listen(serverA)
  const serverC = endpoint()
  const portC = await listen(serverC)
  return { portA, portB, portC, stop: () => { serverA.close(); serverB.close(); serverC.close() } }
}

module.exports = { sitesStart }
