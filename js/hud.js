// DOM overlay: hover tooltips, message feed, flight checklist, manual, settings.
import { formatYear } from './util.js';

export class HUD {
  constructor() {
    this.tip = document.getElementById('tooltip');
    this.msgs = document.getElementById('messages');
    this.check = document.getElementById('checklist');
    this.loc = document.getElementById('location');
    this.help = document.getElementById('help');
    this.logbook = document.getElementById('logbook');
    this.logList = document.getElementById('logList');
    this.logbook.querySelector('[data-close]').addEventListener('click', () => this.hideLog());
    this.logbook.addEventListener('click', (e) => { if (e.target === this.logbook) this.hideLog(); });
    this.tipControl = null; this.tipPtr = { x: 0, y: 0 }; this.tipActive = false;
    this.checklistVisible = true;
    this._lastCheck = '';
  }

  setTooltip(control, ptr, active) {
    this.tipControl = control; this.tipActive = !!active;
    if (ptr) this.tipPtr = { x: ptr.x, y: ptr.y };
    this._renderTip();
  }

  _renderTip() {
    const c = this.tipControl;
    if (!c) { this.tip.style.opacity = 0; return; }
    const val = c.label();
    this.tip.innerHTML = `<div class="tname">${c.name}${val ? ` <span class="tval">${val}</span>` : ''}</div>${this.tipActive || !c.hint ? '' : `<div class="thint">${c.hint}</div>`}`;
    const x = Math.min(window.innerWidth - 300, this.tipPtr.x + 18);
    const y = Math.min(window.innerHeight - 80, this.tipPtr.y + 18);
    this.tip.style.transform = `translate(${x}px, ${y}px)`;
    this.tip.style.opacity = 1;
  }

  message(text, kind = 'info', dur = 4) {
    const el = document.createElement('div');
    el.className = `msg ${kind}`;
    el.textContent = text;
    this.msgs.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 600); }, (dur || 4) * 1000);
    while (this.msgs.children.length > 5) this.msgs.firstChild.remove();
  }

  showLog(entries) {
    this.logList.innerHTML = '';
    const list = [...entries].reverse();
    if (!list.length) { const li = document.createElement('li'); li.textContent = 'No landings recorded yet.'; this.logList.appendChild(li); }
    for (const e of list) {
      const li = document.createElement('li');
      const pad3 = (n) => String(n).padStart(3, '0');
      li.innerHTML = `<span class="when"></span> <span class="where"></span><br><span class="coords"></span>`;
      li.querySelector('.when').textContent = formatYear(e.year);
      li.querySelector('.where').textContent = `— ${e.name}${e.sub ? ', ' + e.sub : ''}`;
      li.querySelector('.coords').textContent = `${pad3(e.x)} · ${pad3(e.y)} · ${pad3(e.z)}${e.trip ? `   trip ${e.trip}` : ''}`;
      this.logList.appendChild(li);
    }
    this.logbook.classList.remove('hidden');
  }

  hideLog() { this.logbook.classList.add('hidden'); }

  toggleHelp(force) {
    const show = force ?? this.help.classList.contains('hidden');
    this.help.classList.toggle('hidden', !show);
    return show;
  }

  toggleChecklist() { this.checklistVisible = !this.checklistVisible; this.check.style.display = this.checklistVisible ? '' : 'none'; }

  update(snap) {
    if (this.tipControl) this._renderTip();
    const l = snap.location;
    const locText = snap.flight.state === 'vortex' ? `<b>TIME VORTEX</b><span>${Math.round(snap.flight.progress * 100)}% to ${snap.targetPreview}</span>`
      : `<b>${l.name}</b><span>${l.sub || ''} · ${formatYear(l.year)}</span>`;
    const bars = `<div class="bars"><i style="--v:${snap.artron}%" class="${snap.artron < 20 ? 'low' : ''}"></i><em>ARTRON ${Math.round(snap.artron)}%</em><i style="--v:${snap.hull}%" class="${snap.hull < 30 ? 'low' : ''}"></i><em>HULL ${Math.round(snap.hull)}%</em></div>`;
    const lhtml = locText + bars;
    if (lhtml !== this._lastLoc) { this.loc.innerHTML = lhtml; this._lastLoc = lhtml; }
    if (!this.checklistVisible) return;
    let html = '';
    const st = snap.flight.state;
    if (st === 'landed') {
      const items = [
        ['target', 'Destination set', 'Databank ▲▼ + SET (SCANNER panel), dials, keypad, or the telepathic plate'],
        ['doors', 'Doors closed', 'DOORS knob (FLIGHT panel) or click the doors'],
        ['collector', 'Collector stowed', 'Yellow-ball COLLECTOR lever (SYSTEMS panel): drag it back, or scroll on it'],
        ['fuel', 'Enough artron energy', `Trip costs ${snap.cost.toFixed(0)}%. Deploy the collector to recharge`],
        ['brake', 'Handbrake released', 'Red grip lever (FLIGHT panel)'],
      ];
      const blocked = new Set(snap.blockers.map((b) => b[0]));
      html = '<h4>PRE-FLIGHT</h4>' + items.map(([k, label, how]) => `<div class="ci ${blocked.has(k) ? 'no' : 'ok'}"><span>${blocked.has(k) ? '○' : '●'}</span>${label}${blocked.has(k) ? `<small>${how}</small>` : ''}</div>`).join('');
      html += snap.blockers.length ? '' : '<div class="go">READY: pull the DEMAT lever toward you</div>';
    } else if (st === 'demat') html = '<h4>DEMATERIALISING</h4><div class="ci ok"><span>●</span>Hold on…</div>';
    else if (st === 'vortex') {
      html = '<h4>IN FLIGHT</h4>';
      html += snap.alert ? `<div class="ci no"><span>!</span>${snap.alert.title}<small>${snap.alert.text}</small></div>` : '<div class="ci ok"><span>●</span>Steady. Watch for alerts</div>';
      html += snap.flight.progress >= 1 ? '<div class="go">ARRIVED: push the DEMAT lever away from you</div>' : `<div class="ci"><span>◔</span>${Math.round(snap.flight.progress * 100)}% · ETA ${Math.max(0, snap.flight.eta).toFixed(0)}s</div>`;
    } else if (st === 'mat') html = '<h4>MATERIALISING</h4><div class="ci ok"><span>●</span>Engage the handbrake for a soft landing</div>';
    if (html !== this._lastCheck) { this.check.innerHTML = html; this._lastCheck = html; }
  }
}
