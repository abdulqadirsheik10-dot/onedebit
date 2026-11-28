// The diagram replays published evidence. It never creates a transaction.
const settlementTrace = (() => {
  const ns = 'http://www.w3.org/2000/svg';
  const group = document.getElementById('plot');
  const replay = document.getElementById('replay');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let animation = 0;
  let paths = [];
  let packets = [];

  function shape(tag, attrs, text) {
    const el = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text) el.textContent = text;
    group.append(el);
    return el;
  }

  function label(x, y, value, small = false, anchor = 'start') {
    shape('text', { x, y, class: small ? 'small' : '', 'text-anchor': anchor }, value);
  }

  function route(d, kind, at, duration) {
    const path = shape('path', { d, class: 'track ' + kind });
    paths.push({ path, at, duration, length: path.getTotalLength() });
    const dot = shape('circle', { r: 5, fill: kind === 'money' ? '#d0ffec' : '#ffd1ac', opacity: 0 });
    packets.push(dot);
  }

  function play() {
    cancelAnimationFrame(animation);
    for (const dot of packets) dot.setAttribute('opacity', 0);
    if (reduce.matches) return;
    let start;
    function frame(now) {
      start ??= now;
      const elapsed = now - start;
      paths.forEach(({ path, at, duration, length }, i) => {
        const t = (elapsed - at) / duration;
        const dot = packets[i];
        if (t < 0 || t >= 1) {
          dot.setAttribute('opacity', 0);
          return;
        }
        const p = path.getPointAtLength(length * t);
        dot.setAttribute('cx', p.x);
        dot.setAttribute('cy', p.y);
        dot.setAttribute('opacity', 1);
      });
      if (elapsed < 3400) animation = requestAnimationFrame(frame);
    }
    animation = requestAnimationFrame(frame);
  }

  function draw(proof, race) {
    cancelAnimationFrame(animation);
    paths = [];
    packets = [];
    group.replaceChildren();
    const price = (Number(proof.receipt.amountBaseUnits) / 10 ** proof.decimals).toFixed(proof.decimals);
    if (race) {
      proof.attempts.forEach((attempt, i) => {
        const y = i ? 155 : 56;
        const value = (Number(attempt.merchantCreditBaseUnits) / 10 ** proof.decimals).toFixed(proof.decimals);
        const paid = BigInt(attempt.merchantCreditBaseUnits) > 0n;
        label(13, y - 2, 'Worker ' + (i ? 'B' : 'A'));
        label(13, y + 18, '+' + value, true);
        route('M113 '+y+' H170 C219 '+y+' 214 106 265 106 H316', paid ? 'money' : 'retry', 80, paid ? 1200 : 1950);
        shape('circle', {cx:113,cy:y,r:5,class:'node'});
      });
      route('M330 106 H536', 'money', 1280, 850);
      label(324, 76, 'Receipt', true, 'middle');
      label(542, 139, 'Merchant', false, 'middle');
      label(542, 158, '+' + price, true, 'middle');
      shape('rect', {x:537,y:101,width:10,height:10,class:'destination'});
    } else {
      label(13, 53, 'Seller'); label(13, 74, 'HTTP reply', true);
      route('M113 56 H246', 'retry', 70, 700);
      shape('path',{d:'M249 49l14 14m0-14l-14 14',fill:'none',stroke:'#ffb684','stroke-width':3});
      label(277, 61, 'Connection lost', true);
      label(13, 153, 'Buyer'); label(13, 173, 'Saved order', true);
      route('M113 155 H179 C222 155 215 106 271 106 H316', 'money', 900, 1050);
      route('M330 106 H536', 'money', 1950, 900);
      label(324, 139, 'Receipt', true, 'middle');
      label(541, 139, 'Verified', false, 'middle');
      label(541, 158, 'Paid', true, 'middle');
      shape('circle', {cx:113,cy:155,r:5,class:'node'});
      shape('rect', {x:537,y:101,width:10,height:10,class:'destination'});
    }
    shape('path',{d:'M323 92l14 14-14 14-14-14z',class:'diamond'});
    shape('circle',{cx:323,cy:106,r:3,fill:'#a2efd6'});
    const summary = race ? 'Two signed attempts · one merchant credit' : 'Reply lost · receipt recovered with the seller offline';
    document.getElementById('scopeTitle').textContent = race ? 'Recorded retry trace' : 'Recorded recovery trace';
    document.getElementById('traceName').textContent = race ? 'Concurrent retry' : 'Lost response';
    document.getElementById('traceDesc').textContent = summary;
    document.getElementById('traceSummary').textContent = summary;
    for (const dot of packets) group.append(dot);
    replay.disabled = false;
    replay.hidden = reduce.matches;
    play();
  }
  reduce.addEventListener('change', () => {
    replay.hidden = reduce.matches;
    if (reduce.matches) {cancelAnimationFrame(animation);packets.forEach(dot => dot.setAttribute('opacity', 0));}
  });
  replay.addEventListener('click', play);
  return {draw};
})();
