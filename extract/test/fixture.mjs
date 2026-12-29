// A made-up chat page, in the shape such pages have when they are kept: a side list, the turns,
// a box to type in; words of the page's own (button labels, screen-reader labels) between the
// content; code drawn two ways; a table, a list, a formula. None of it is anyone's chat.

export const FIXTURE_TITLE = 'Tide tables for a rowing trip'

// An answer drawn in a shadow root (closed), as ChatGPT draws its answers since late December 2026: a
// host, its tree with a style of its own, one more tree inside it, a slot filled from outside, bold
// words and a dividing line made of plain boxes. A browser that loads it makes real shadow roots of it.
export const FIXTURE_SHADOW_TURN = `<div data-turn-response="true"><div data-response-body="true"><div class="widget"><box-renderer><template shadowrootmode="closed"><style>.w{color:navy}</style>
<div class="w"><p>The <span data-w-component="bold">spring tide</span> comes on Friday.</p>
<div data-w-component="divider"></div>
<h3>Before you go</h3>
<ul><li><div><p>Read the notice</p></div></li><li><div><p><slot name="last">nothing given</slot></p></div></li></ul>
<box-inner><template shadowrootmode="open"><p>Turn back at the red buoy.</p></template></box-inner></div></template><span slot="last">Charge the lamp</span><i>never shown</i></box-renderer></div></div></div>`

export function fixtureHtml(option = {}) {
  const turnExtra = option.turnExtra ?? ''
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${FIXTURE_TITLE}</title>
<style>.sf-hidden{display:none}</style>
<script>window.neverRead = 1</script>
</head>
<body>
<div id="app">
  <nav aria-label="Chat history"><a href="/c/1">An older chat</a><a href="/c/2">Another one</a></nav>
  <main>
    <header><button data-testid="model-switcher">Model 5</button><time datetime="2026-06-27T10:15:00+09:00">27 Jun</time></header>
    <section data-turn-key="t1" data-conversation-role="user">
      <h4 class="sr-only">You said:</h4>
      <div data-user-message-bubble="true"><div class="whitespace-pre-wrap">When is high tide at the pier?
I row at dawn.</div></div>
      <div class="actions"><button aria-label="Copy">Copy</button><button aria-label="Edit">Edit</button></div>
    </section>
    <section data-turn-key="t2" data-conversation-role="assistant" data-model="model-5-large">
      <h4 class="sr-only">The assistant said:</h4>
      <div data-turn-response="true"><div data-response-body="true">
        <p>High tide is at <strong>05:40</strong>, so <em>dawn</em> works. See the <a href="https://example.org/tides?pier=1">tide office</a>.</p>
        <h3>What to bring</h3>
        <ul><li>A lamp<ul><li>and spare cells</li></ul></li><li>Gloves</li></ul>
        <ol start="3"><li>Check the wind</li><li>Tell someone</li></ol>
        <div data-code-block="true" data-language="python">
          <div data-markdown-copy="exclude" class="code-head"><span>python</span><button>Copy code</button></div>
          <pre><code><span class="line">def tide(hour):</span><span class="line">    return hour * 2</span></code></pre>
        </div>
        <p>Run it with <code>tide(5)</code>.</p>
        <table><thead><tr><th>Day</th><th>High</th></tr></thead><tbody><tr><td>Mon</td><td>05:40</td></tr><tr><td>Tue</td><td>06:25</td></tr></tbody></table>
        <blockquote><p>Never row alone.</p></blockquote>
        <p>The height follows <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>h</mi></mrow><annotation encoding="application/x-tex">h = a\\sin(\\omega t)</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">h=asin(ωt)</span></span> roughly.</p>
        <span class="sf-hidden">a hidden draft</span>
      </div></div>
      <div class="actions"><button aria-label="Copy">Copy</button><button aria-label="Good answer">Good</button></div>
    </section>
    <section data-turn-key="t3" data-conversation-role="user">
      <h4 class="sr-only">You said:</h4>
      <div data-user-message-bubble="true"><div class="whitespace-pre-wrap">And on Tuesday?</div></div>
    </section>
    <section data-turn-key="t4" data-conversation-role="assistant" data-model="model-5-large">
      <h4 class="sr-only">The assistant said:</h4>
      <div data-turn-response="true"><div data-response-body="true">
        <p>On Tuesday it is 06:25.</p>
        <pre><code class="language-sh">echo "row"
echo "home"</code></pre>
      </div></div>${turnExtra}
    </section>
    <form><div contenteditable="true" data-placeholder="Ask anything"></div><p class="disclaimer">Answers can be wrong. Check what matters.</p></form>
  </main>
</div>
</body>
</html>`
}

// a recipe that reads the page above
export function fixtureRecipe() {
  return {
    kind: 'chat',
    fit: [{ select: '[data-turn-key]' }, { select: '[data-response-body]' }],
    area: '[data-turn-key]',
    message: [
      { role: 'user', select: '[data-user-message-bubble=true]', content: 'text' },
      { role: 'assistant', select: '[data-response-body]', model: { closest: '[data-turn-key]', attr: 'data-model' } }
    ],
    drop: ['.sr-only', '.actions', '[data-markdown-copy=exclude]', '.katex-html'],
    block: [
      { select: '[data-code-block]', as: 'code', language: { attr: 'data-language' }, text: { select: '.line', join: '\n' } },
      { select: '.katex', as: 'math', isInline: true, text: { select: 'annotation' } }
    ],
    time: { select: 'main time', attr: 'datetime' }
  }
}
