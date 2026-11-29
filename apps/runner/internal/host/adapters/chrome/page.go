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
  // with. A heuristic that fails safe: a control it wrongly names only
  // needs a submit, which asks the person.
  var WEIGHTY = /\b(buy|pay|purchase|order|checkout|check out|book|reserve|subscribe|donate|transfer|send|post|publish|confirm|place|complete|delete|sign up|register)\b/i;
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
  function submitsForm(el) {
    var tag = el.tagName;
    var type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'BUTTON') return type === '' || type === 'submit';
    return tag === 'INPUT' && (type === 'submit' || type === 'image');
  }
  function postsOf(el) {
    var form = el.form || (el.closest && el.closest('form'));
    return Boolean(form) && (form.getAttribute('method') || 'get').toLowerCase() === 'post';
  }
  function consequentialOf(el) {
    var role = roleOf(el);
    if (role !== 'button' && role !== 'link' && role !== 'menuitem') return false;
    if (submitsForm(el) && postsOf(el)) return true;
    return WEIGHTY.test(nameOf(el));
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
  return JSON.stringify({ x: x, y: y, consequential: consequentialOf(el) });
})`

// pointedScript is whether a click at a point of the picture would land on a
// consequential control.
const pointedScript = `(function (x, y) {` + describe + `
  var hit = document.elementFromPoint(x, y);
  var el = hit && hit.closest(SELECTOR);
  return Boolean(el) && consequentialOf(el);
})`

// focusedScript is whether a key that submits (Enter, or Space on a button)
// would submit something consequential from where the focus is: a
// consequential control, or a field of a form that posts.
const focusedScript = `(function (enter) {` + describe + `
  var el = document.activeElement;
  if (!el || el === document.body) return false;
  if (consequentialOf(el)) return true;
  return enter && roleOf(el) === 'textbox' && el.tagName !== 'TEXTAREA' && postsOf(el);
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

// textScript is the page's whole visible text, for a submit's checks: what
// the page must still show is looked for in all of it, not its first part.
const textScript = `(document.body ? document.body.innerText : '')`
