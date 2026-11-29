package chrome

// describe is what every script that reads a control shares: what it is,
// what it says, and whether it submits something consequential. The same
// functions name a control when the page is listed and again when an action
// is about to touch it, so a control that changed under its ref is seen.
const describe = `
  var ATTR = 'data-oppenheimer-ref';
  var SELECTOR = 'a[href],button,input:not([type=hidden]),textarea,select,summary,' +
    '[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],' +
    '[role=option],[role=switch],[role=textbox],[role=combobox],[contenteditable=""],[contenteditable=true]';
  // Words a control that commits money, a booking or a message is named
  // with, in the languages the product's people write in. A word list
  // misses what it does not name, so it is one of three signs, not the
  // only one: a form's submit control counts unless its form says it only
  // gets (a search), and a click or Enter the runner cannot place is refused.
  var WEIGHTY = new RegExp('(^|[^\\p{L}])(' + [
    'buy', 'pay', 'purchase', 'order', 'checkout', 'check out', 'book', 'reserve', 'subscribe',
    'donate', 'transfer', 'send', 'post', 'publish', 'confirm', 'place', 'complete', 'delete',
    'remove', 'sign up', 'register', 'submit', 'proceed',
    'comprar', 'compra', 'pagar', 'paga', 'reservar', 'reserva', 'pedido', 'pedir', 'enviar',
    'envía', 'publicar', 'confirmar', 'eliminar', 'borrar', 'suscribirse', 'tramitar', 'finalizar',
    'comprar ara', 'pagament', 'enviar ara', 'confirma',
    'kaufen', 'bezahlen', 'bestellen', 'buchen', 'senden', 'absenden', 'löschen', 'abonnieren',
    'acheter', 'payer', 'commander', 'réserver', 'envoyer', 'publier', 'supprimer', 'confirmer', 'valider',
    'acquista', 'pagare', 'prenota', 'invia', 'ordina', 'elimina', 'conferma',
    'finalizar compra', 'encomendar'
  ].join('|') + ')(?![\\p{L}])', 'iu');
  function cut(text) { return (text || '').replace(/\s+/g, ' ').trim().slice(0, 200); }
  function roleOf(el) {
    var role = el.getAttribute('role');
    if (role) return role;
    var tag = el.tagName.toLowerCase();
    if (tag === 'a') return 'link';
    if (tag === 'button' || tag === 'summary') return 'button';
    if (tag === 'select') return 'select';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'input') {
      var type = (el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'checkbox' || type === 'radio') return type;
      if (type === 'submit' || type === 'button' || type === 'reset' || type === 'image') return 'button';
      return 'textbox';
    }
    return 'textbox';
  }
  function nameOf(el) {
    var label = el.getAttribute('aria-label');
    if (!label && el.labels && el.labels.length) label = el.labels[0].innerText;
    if (!label && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA' && el.tagName !== 'SELECT') label = el.innerText;
    if (!label && (el.type === 'submit' || el.type === 'button')) label = el.value;
    return cut(label || el.getAttribute('placeholder') || el.getAttribute('title') ||
      el.getAttribute('alt') || el.getAttribute('name') || '');
  }
  // submitsForm is whether pressing el sends a form, from what it is, not
  // what its role says: a button's default is to submit, and a role of
  // tab or switch on it changes nothing about that.
  // The type is the browser's, not the attribute's: a button whose type
  // attribute is missing or not one it knows submits.
  function submitsForm(el) {
    var tag = el.tagName;
    var type = String(el.type || '').toLowerCase();
    if (tag === 'BUTTON') return type === 'submit';
    return tag === 'INPUT' && (type === 'submit' || type === 'image');
  }
  function formOf(el) {
    return el.form || (el.closest && el.closest('form')) || null;
  }
  // Only a form that says it gets (a search) is known to send nothing that
  // commits: one with no method is often sent by the page's own script. A
  // submitter's own formmethod overrides its form's.
  function onlyGets(form, submitter) {
    var method = (submitter && submitter.getAttribute('formmethod')) || form.getAttribute('method') || '';
    return method.toLowerCase() === 'get';
  }
  function consequentialOf(el) {
    var form = formOf(el);
    if (submitsForm(el) && form && !onlyGets(form, el)) return true;
    var role = roleOf(el);
    if (role !== 'button' && role !== 'link' && role !== 'menuitem' && !submitsForm(el)) return false;
    return WEIGHTY.test(nameOf(el));
  }
  // weightyAt is whether pressing what is under a point could commit
  // something. What the runner cannot read counts: a frame (payment fields
  // often are one), and anything clickable it does not list, judged by its
  // words; a label presses its control.
  function weightyAt(hit) {
    if (!hit) return false;
    if (hit.tagName === 'IFRAME' || hit.tagName === 'FRAME' || hit.tagName === 'EMBED' || hit.tagName === 'OBJECT') return true;
    var label = hit.closest('label');
    if (label && label.control && consequentialOf(label.control)) return true;
    var listed = hit.closest(SELECTOR);
    if (listed && consequentialOf(listed)) return true;
    for (var el = hit; el && el !== document.body; el = el.parentElement) {
      if (WEIGHTY.test(cut(el.innerText || el.getAttribute('aria-label') || ''))) {
        if (el === hit || el.onclick || el.hasAttribute('onclick') || el.hasAttribute('tabindex') ||
            getComputedStyle(el).cursor === 'pointer') return true;
      }
    }
    return false;
  }
  // focusCommits is whether a key that submits (Enter with any modifier, or
  // Space on a button) commits from where the focus is: a consequential
  // control, a frame, or, for Enter, anything but a link or a button that
  // does not commit (any field, whatever its ARIA role, a multi-line one
  // included: a chat sends on Enter or Ctrl+Enter), unless its form says it
  // only gets (a search). A new line goes in with type, never with a key.
  function focusCommits(enter) {
    var el = document.activeElement;
    if (!el || el === document.body) return false;
    if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') return true;
    if (consequentialOf(el)) return true;
    if (!enter) return false;
    // Only what Enter presses like a click is let through: a link, and a
    // button already found not to commit. Anything else (a field whatever
    // its role says, a combobox, an editable box) may send what holds it.
    var tag = el.tagName;
    if (tag === 'A') return false;
    if (tag === 'BUTTON' || tag === 'SUMMARY' ||
        (tag === 'INPUT' && /^(button|reset|checkbox|radio)$/i.test(el.type))) return false;
    var form = formOf(el);
    if (!form) return true;
    // Enter presses one of the form's submit controls. Which one is the
    // browser's to say, so every one counts: if any would commit as a
    // click on it would (its method or its words), Enter does too.
    var submitters = submittersOf(form);
    for (var i = 0; i < submitters.length; i++) {
      if (consequentialOf(submitters[i]) || !onlyGets(form, submitters[i])) return true;
    }
    return !onlyGets(form, null);
  }
  // submittersOf is every control that submits form, in it or tied to it by
  // a form attribute, image inputs included (form.elements leaves them out).
  function submittersOf(form) {
    var found = Array.prototype.slice.call(form.querySelectorAll('button,input'));
    if (form.id) {
      found = found.concat(Array.prototype.slice.call(
        document.querySelectorAll('[form="' + CSS.escape(form.id) + '"]')));
    }
    return found.filter(function (el) { return submitsForm(el) && formOf(el) === form; });
  }
  // wouldCommit is the policy, once: a control by its ref, what lies under
  // a point of the picture, or a key press where the focus is.
  function wouldCommit(kind, a, b) {
    if (kind === 'ref') {
      var el = document.querySelector('[' + ATTR + '="' + a + '"]');
      return Boolean(el) && consequentialOf(el);
    }
    if (kind === 'point') return weightyAt(document.elementFromPoint(a, b));
    if (kind === 'key') return focusCommits(a === 'enter');
    return true;
  }
`

// listScript reads the page for a bot: the visible things it can act on,
// each stamped with a ref (`data-oppenheimer-ref`) a later action finds it
// by, and, when asked, the page's text. It answers a JSON string. A password
// field's value is never read.
const listScript = `(function (maxElements, wantText) {` + describe + `
  document.querySelectorAll('[' + ATTR + ']').forEach(function (old) { old.removeAttribute(ATTR); });
  function valueOf(el) {
    var tag = el.tagName;
    if (tag === 'INPUT') {
      var type = (el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'password') return el.value ? '(hidden)' : '';
      if (type === 'checkbox' || type === 'radio') return el.checked ? 'checked' : '';
      if (type === 'submit' || type === 'button' || type === 'reset') return '';
      return cut(el.value);
    }
    if (tag === 'TEXTAREA') return cut(el.value);
    if (tag === 'SELECT') return cut(el.selectedOptions.length ? el.selectedOptions[0].text : '');
    return '';
  }
  var seen = [];
  document.querySelectorAll(SELECTOR).forEach(function (el) {
    var box = el.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return;
    var style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || el.disabled) return;
    var inView = box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
    seen.push({ el: el, inView: inView });
  });
  // What is on screen now comes first when the page holds more than is listed.
  seen.sort(function (a, b) { return (b.inView ? 1 : 0) - (a.inView ? 1 : 0); });
  var elements = seen.slice(0, maxElements).map(function (item, index) {
    var ref = 'e' + (index + 1);
    item.el.setAttribute(ATTR, ref);
    var entry = { ref: ref, role: roleOf(item.el), name: nameOf(item.el) };
    var value = valueOf(item.el);
    if (value) entry.value = value;
    if (consequentialOf(item.el)) entry.consequential = true;
    return entry;
  });
  return JSON.stringify({
    title: document.title.slice(0, 300),
    elements: elements,
    more: seen.length > maxElements,
    text: wantText && document.body ? document.body.innerText : ''
  });
})`

// pointScript finds the element a ref names, checks it is still the control
// listed under that ref (its role and name), brings it into view, makes a
// link open in this tab rather than a new one the bot would not see, and
// checks nothing covers its middle, where the click lands. It answers JSON:
// the point, or why not.
const pointScript = `(function (ref, role, name) {` + describe + `
  var el = document.querySelector('[' + ATTR + '="' + ref + '"]');
  if (!el) return JSON.stringify({ missing: true });
  if (roleOf(el) !== role || nameOf(el) !== name) {
    return JSON.stringify({ changed: roleOf(el) + ' ' + JSON.stringify(nameOf(el)) });
  }
  el.scrollIntoView({ block: 'center', inline: 'center' });
  var link = el.closest('a[target]');
  if (link) link.removeAttribute('target');
  var box = el.getBoundingClientRect();
  var x = Math.round(box.left + box.width / 2), y = Math.round(box.top + box.height / 2);
  var hit = document.elementFromPoint(x, y);
  if (!hit || (hit !== el && !el.contains(hit))) return JSON.stringify({ covered: true });
  return JSON.stringify({ x: x, y: y });
})`

// commitsScript is the one live check of whether an action would commit
// something: wouldCommit in describe, for a ref, a point or a key press.
// Every action that presses or types asks it, so a new way a control can
// commit is a change to describe alone.
const commitsScript = `(function (kind, a, b) {` + describe + `
  return wouldCommit(kind, a, b);
})`

// clearScript empties the field a ref names before text is typed into it,
// so typing replaces what it held, as a person selecting it all would.
const clearScript = `(function (ref) {
  var el = document.querySelector('[data-oppenheimer-ref="' + ref + '"]');
  if (!el) return false;
  el.focus();
  if (typeof el.select === 'function') el.select();
  else if (el.isContentEditable) document.execCommand('selectAll');
  return true;
})`

// textScript is what the page shows, for a submit's checks: its whole
// visible text, not its first part, and what its fields hold now (a
// recipient, a date, a message), which the text leaves out. A password's
// value is never read.
const textScript = `(function () {
  var parts = [document.body ? document.body.innerText : ''];
  document.querySelectorAll('input:not([type=hidden]):not([type=password]),textarea,select').forEach(function (el) {
    var box = el.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return;
    var type = (el.getAttribute('type') || '').toLowerCase();
    if (type === 'checkbox' || type === 'radio' || type === 'submit' || type === 'button') return;
    if (el.tagName === 'SELECT') {
      if (el.selectedOptions.length) parts.push(el.selectedOptions[0].text);
      return;
    }
    if (el.value) parts.push(el.value);
  });
  return parts.join('\n');
})()`
