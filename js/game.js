// Ship state + flight model. Wires console controls to systems.
import { audio } from './audio.js';
import { PRESETS, EARTH, resolveDestination, travelDistance, YEAR_MIN, YEAR_MAX } from './destinations.js';
import { clamp, formatYear, pad, wrap } from './util.js';

const SAVE_KEY = 'tardis-sim-save-v1';
const DEMAT_TIME = 9, MAT_TIME = 9;
const HELMIC = ['I', 'II', 'III', 'IV', 'V', 'VI'];

export class Game {
  constructor({ cons, room, exterior, scanner, hud, effects }) {
    this.c = cons; this.room = room; this.ext = exterior; this.scanner = scanner; this.hud = hud; this.fx = effects;
    const saved = this._load();
    this.s = {
      location: saved?.location || { x: EARTH.x, y: EARTH.y, z: EARTH.z, year: 2026 },
      previous: saved?.previous || null,
      target: saved?.target || { x: EARTH.x, y: EARTH.y, z: EARTH.z, year: 2026 },
      artron: saved?.artron ?? 100,
      hull: saved?.hull ?? 100,
      flight: { state: 'landed', t: 0, progress: 0, eta: 0, shake: 0, turbulence: 0, drift: 0, duration: 30, arrivedNotified: false },
      keypad: '',
      alert: null,
      trips: saved?.trips || 0,
      visited: saved?.visited || [],
      hat: saved?.hat || 'trilby',
    };
    this.awayExtra = 0; this.inWing = false;
    this.event = null;
    this.nextEventIn = 8;
    this.targetEnvCache = null;
    this._wire();
    this._enterLocation(true);
    if (!this.s.visited.length) this._logVisit();
    this._syncNavDisplays();
    this.scanner.addLog('Systems online. Welcome aboard.');
  }

  // --------------------------------------------------------------- helpers
  get ctl() { return this.c.controls; }
  get state() { return this.s.flight.state; }
  get stabilisersOn() { return this.ctl.stabilisers.filter((t) => t.on).length; }

  _save() {
    try {
      const { location, previous, target, artron, hull, trips, visited, hat } = this.s;
      localStorage.setItem(SAVE_KEY, JSON.stringify({ location, previous, target, artron, hull, trips, visited, hat }));
    } catch { /* storage may be unavailable */ }
  }
  _load() { try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; } }
  resetSave() { try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ } location.reload(); }

  msg(text, kind = 'info', dur) { this.hud.message(text, kind, dur); this.scanner.addLog(text); }

  _cost() {
    const d = travelDistance(this.s.location, this.s.target);
    const speed = this.ctl.throttle.index;
    return { d, cost: clamp(2 + d * 0.45 * (0.8 + speed * 0.06), 2, 95) };
  }

  _syncNavDisplays() {
    const t = this.s.target;
    this.c.displays.coordX.setText(pad(t.x, 3));
    this.c.displays.coordY.setText(pad(t.y, 3));
    this.c.displays.coordZ.setText(pad(t.z, 3));
    this.c.displays.year.setText(t.year < 0 ? `-${String(Math.abs(t.year)).padStart(8, ' ')}`.slice(-9) : String(t.year).padStart(9, ' '));
    const env = resolveDestination(t.x, t.y, t.z, t.year);
    this.targetEnvCache = env;
    this.targetPreview = `${env.name} — ${env.sub || ''}`;
  }

  setTarget(t, { animate = true } = {}) {
    const prev = { ...this.s.target };
    this.s.target = { x: wrap(Math.round(t.x), 0, 1000), y: wrap(Math.round(t.y), 0, 1000), z: wrap(Math.round(t.z), 0, 1000), year: clamp(Math.round(t.year), YEAR_MIN, YEAR_MAX) };
    if (animate) {
      for (const a of ['X', 'Y', 'Z']) {
        const d = this.s.target[a.toLowerCase()] - prev[a.toLowerCase()];
        this.ctl['coord' + a].nudge(clamp(d, -80, 80));
      }
      this.ctl.yearCrank.nudge(clamp((this.s.target.year - prev.year) / 100, -40, 40));
    }
    this._syncNavDisplays();
    if (this.state === 'vortex') { this.s.flight.retarget = true; }
  }

  // --------------------------------------------------------------- wiring
  _wire() {
    const C = this.ctl;
    for (const a of ['X', 'Y', 'Z']) {
      C['coord' + a].listen((evt, step) => {
        if (evt !== 'step') return;
        const k = a.toLowerCase();
        this.s.target[k] = wrap(this.s.target[k] + step, 0, 1000);
        this._syncNavDisplays();
      });
    }
    C.yearCrank.listen((evt, step) => {
      if (evt !== 'step') return;
      const mult = [1, 10, 100, 1000, 10000][C.yearMult.index];
      this.s.target.year = clamp(this.s.target.year + step * mult, YEAR_MIN, YEAR_MAX);
      this._syncNavDisplays();
    });
    C.keys.forEach((b) => b.listen((evt) => { if (evt === 'press') this._key(b.key); }));
    C.navRandom.listen((evt) => {
      if (evt !== 'press') return;
      const r = Math.random;
      const year = Math.round(r() < 0.7 ? -3000 + r() * 60000 : (r() - 0.3) * 5e6);
      this.setTarget({ x: r() * 1000, y: r() * 1000, z: r() * 1000, year });
      audio.chirp(true);
      this.msg(`Randomiser: ${this.targetPreview}`);
    });
    C.navHome.listen((evt) => {
      if (evt !== 'press') return;
      this.setTarget({ ...EARTH, year: 2026 }); audio.chirp(true);
      this.msg('Home coordinates loaded: Earth, 2026');
    });
    C.listUp.listen((evt) => { if (evt === 'press') { this.scanner.listIndex = (this.scanner.listIndex - 1 + PRESETS.length) % PRESETS.length; this.scanner.setMode('NAV'); audio.beep(1200, 0.04); } });
    C.listDown.listen((evt) => { if (evt === 'press') { this.scanner.listIndex = (this.scanner.listIndex + 1) % PRESETS.length; this.scanner.setMode('NAV'); audio.beep(1000, 0.04); } });
    C.listSelect.listen((evt) => {
      if (evt !== 'press') return;
      const p = PRESETS[this.scanner.listIndex];
      this.setTarget(p); audio.chirp(true);
      this.scanner.setMode('NAV');
      this.msg(`Destination set: ${p.name}, ${formatYear(p.year)}`, 'good');
    });
    C.scanModes.forEach((b) => b.listen((evt) => { if (evt === 'press') { this.scanner.setMode(b.mode); audio.beep(700, 0.05); } }));
    C.dimmer.listen((evt, v) => { if (evt === 'change') this.room.dimmer = v; });
    this.room.dimmer = C.dimmer.value;
    C.volume.listen((evt, i) => { if (evt === 'change') audio.setVolume(i / 10); });
    C.bell.listen((evt) => { if (evt === 'press') audio.bell(1); });
    C.fastReturn.listen((evt, v) => {
      if (evt !== 'change' || !v) return;
      if (!this.s.previous) { this.msg('Fast return: no previous landing on record.', 'warn'); audio.error(); }
      else { this.setTarget(this.s.previous); this.msg(`Fast return set: ${resolveDestination(this.s.previous.x, this.s.previous.y, this.s.previous.z, this.s.previous.year).name}, ${formatYear(this.s.previous.year)}`, 'good'); audio.chirp(true); }
      setTimeout(() => C.fastReturn.set(false, true), 900);
    });
    C.telepathic.listen((evt) => {
      if (evt === 'complete') {
        const r = Math.random();
        let t;
        if (r < 0.6) t = PRESETS[Math.floor(Math.random() * PRESETS.length)];
        else t = { x: Math.random() * 1000, y: Math.random() * 1000, z: Math.random() * 1000, year: Math.round(Math.random() * 40000 - 5000) };
        this.setTarget(t);
        audio.chirp(true); audio.bell(0.25);
        this.msg(`The ship hums in your head… it wants to go to ${this.targetPreview}.`, 'good', 6);
      } else if (evt === 'end') {
        if (!this.ctl.telepathic._fired) this.msg('Telepathic link broken — keep your hand on the plate.', 'info');
      }
    });
    // doors: rotary on the console and the door leaves themselves
    C.doors.listen((evt, i) => { if (evt === 'change') this.setDoors(i === 1, 'console'); });
    this.room.doors.control.listen((evt) => { if (evt === 'toggle') this.setDoors(!this.doorsOpen, 'door'); });
    C.handbrake.listen((evt, i) => {
      if (evt !== 'change') return;
      if (i === 1 && this.state === 'vortex') { this.msg('Handbrake in the vortex: the ship lurches violently!', 'warn'); this._jolt(0.8); this._damage(6, 'Brake strain'); }
    });
    C.collector.listen((evt, i) => { if (evt === 'change' && i === 1 && this.state !== 'landed') { this.msg('The collector cannot deploy in flight.', 'warn'); audio.error(); setTimeout(() => C.collector.set(0), 300); } });
    C.antigrav.listen((evt, v) => { if (evt === 'change' && this.state === 'landed') this.ext.setHover(v); });
    C.demat.listen((evt, i) => { if (evt === 'change') this._demat(i); });
    C.demat.listen((evt) => { if (evt === 'locked') this.msg('Demat lever is locked.', 'warn'); });
    C.shields.listen((evt) => { if (evt === 'locked') this.msg('Lift the red safety cover first.', 'info'); });
    C.fastReturn.listen((evt) => { if (evt === 'locked') this.msg('Lift the red safety cover first.', 'info'); });
    C.compensator.listen((evt) => { if (evt === 'pump') this._onPump(); });
    const ROTOR_TINTS = [0x63e8ff, 0xffa040, 0x4cff8a, 0xb070ff, 0xf2f4ff];
    C.rotorTint.listen((evt, i) => { if (evt === 'change') this.c.rotor.baseColor.setHex(ROTOR_TINTS[i]); });
    C.roundelTint.listen((evt, i) => { if (evt === 'change') this.room.setTint(i); });
    C.gravity.listen((evt, v) => {
      if (evt !== 'change') return;
      if (!v) { this.msg('Artificial gravity off. Wheee!', 'warn'); audio.chirp(false); } else { this.msg('Gravity restored.', 'info'); audio.clunk(0, 1.4); this._jolt(0.5); }
    });
    C.airShell.listen((evt, v) => { if (evt === 'change') this.msg(v ? 'Air shell up: the doors are safe to open in flight.' : 'Air shell down.', 'info'); });
    C.hum.listen((evt, v) => { if (evt === 'change') this.humLevel = v ? 1 : 0.12; });
    C.scannerPower.listen((evt, v) => { if (evt === 'change' && v) this.scanner.staticBurst = 1.5; });
    const CHAM = ['The chameleon circuit whirs… and gives up. Still stuck.', 'Chameleon circuit: no change. It likes the current look.', 'Chameleon circuit engaged! The exterior remains exactly the same.'];
    C.chameleon.listen((evt) => { if (evt === 'press') { this.msg(CHAM[Math.floor(Math.random() * CHAM.length)], 'info'); audio.grind(0.5); } });
    this.humLevel = 1;
  }

  get doorsOpen() { return this.room.doors.target === 1; }

  setDoors(open, src) {
    if (open === this.doorsOpen) return;
    this.room.doors.setOpen(open);
    audio.doorCreak(open);
    if (src !== 'console') this.ctl.doors.set(open ? 1 : 0, true);
    if (open && this.state === 'vortex') {
      if (this.ctl.airShell.on) this.msg('Doors open in the vortex. The air shell is holding. Enjoy the view.', 'good', 5);
      else { this.msg('Doors open in the vortex! Raise the AIR SHELL (FLIGHT panel) or close them!', 'warn', 5); audio.bell(0.6); }
    }
    if (open && (this.state === 'demat' || this.state === 'mat')) this.msg('Opening the doors mid-transition is… ill-advised.', 'warn');
  }

  _key(k) {
    const s = this.s;
    if (/\d/.test(k)) { if (s.keypad.replace('-', '').length < 8) s.keypad += k; audio.beep(1400 + Number(k) * 40, 0.04, 0, 0.08); }
    else if (k === 'C') { s.keypad = ''; audio.beep(500, 0.06); }
    else if (k === '±') { s.keypad = s.keypad.startsWith('-') ? s.keypad.slice(1) : '-' + s.keypad; audio.beep(900, 0.04); }
    else {
      const v = parseInt(s.keypad, 10);
      if (isNaN(v)) { audio.error(); this.msg('Type a number on the keypad first.', 'info'); return; }
      const t = { ...s.target };
      if (k === 'T') t.year = v; else t[k.toLowerCase()] = clamp(Math.abs(v), 0, 999);
      this.setTarget(t);
      audio.chirp(true);
      this.msg(k === 'T' ? `Target year set: ${formatYear(this.s.target.year)}` : `${k} coordinate set: ${pad(this.s.target[k.toLowerCase()], 3)}`);
      s.keypad = '';
    }
    this.c.displays.keypad.setText(s.keypad || '');
  }

  // --------------------------------------------------------------- flight
  takeoffBlockers() {
    const C = this.ctl, b = [];
    if (this.doorsOpen) b.push(['doors', 'Close the doors (DOORS knob on the FLIGHT panel, or click the doors)']);
    if (C.collector.index === 1) b.push(['collector', 'Stow the artron collector: yellow-ball lever on the SYSTEMS panel']);
    if (C.handbrake.index === 1) b.push(['brake', 'Release the handbrake (red grip, FLIGHT panel)']);
    const t = this.s.target, l = this.s.location;
    if (t.x === l.x && t.y === l.y && t.z === l.z && t.year === l.year) b.push(['target', 'Set a destination (SCANNER databank, NAVIGATION dials, keypad or telepathic plate)']);
    if (this._cost().cost > this.s.artron) b.push(['fuel', 'Not enough artron energy: deploy the collector while landed']);
    return b;
  }

  _demat(i) {
    const C = this.ctl;
    const st = this.state;
    if (i === 1 && st === 'landed') {
      const blockers = this.takeoffBlockers();
      const hard = blockers.filter(([k]) => k !== 'brake');
      if (C.handbrake.index === 1) {
        audio.grind(1.8); this._jolt(0.4);
        this.msg('The engines grind — the handbrake is still on!', 'warn');
        setTimeout(() => C.demat.set(0), 500);
        return;
      }
      if (hard.length) {
        audio.error(); this.msg(hard[0][1], 'warn');
        setTimeout(() => C.demat.set(0), 400);
        return;
      }
      const { cost, d } = this._cost();
      this.s.artron -= cost;
      const f = this.s.flight;
      f.state = 'demat'; f.t = 0; f.progress = 0; f.drift = 0; f.arrivedNotified = false;
      const speed = 0.55 + C.throttle.index * 0.12;
      f.duration = clamp(14 + d * 0.35, 14, 70) / speed;
      f.from = { ...this.s.location };
      f.dest = { ...this.s.target };
      this.event = null; this.nextEventIn = 6 + Math.random() * 4;
      audio.travel('demat', DEMAT_TIME);
      audio.vortexSound(DEMAT_TIME);
      this.msg(`Dematerialising… bound for ${this.targetPreview}, ${formatYear(this.s.target.year)}`, 'good', 5);
      this.s.trips++;
      return;
    }
    if (i === 0 && st === 'vortex') {
      const f = this.s.flight;
      if (f.progress < 0.995) this.msg('Emergency materialisation! We will land short of the target.', 'warn', 5);
      this._startMat();
      return;
    }
    if (i === 0 && st === 'demat') {
      // aborting during take-off: drop back where we were
      this.msg('Take-off aborted. Re-materialising in place.', 'warn');
      this.s.flight.abort = true;
      return;
    }
  }

  _startMat() {
    const f = this.s.flight;
    f.state = 'mat'; f.t = 0;
    if (this.event) this._resolveEvent(false, true);
    // work out where we actually land
    const p = clamp(f.progress, 0, 1);
    const from = f.from, dest = this.s.target;
    let land;
    if (p >= 0.995) land = { ...dest };
    else {
      land = {
        x: Math.round(from.x + (dest.x - from.x) * p + (Math.random() - 0.5) * 40),
        y: Math.round(from.y + (dest.y - from.y) * p + (Math.random() - 0.5) * 40),
        z: Math.round(from.z + (dest.z - from.z) * p + (Math.random() - 0.5) * 40),
        year: Math.round(from.year + (dest.year - from.year) * p),
      };
    }
    // drift from mishandled flight + helmic regulator setting during the run
    if (f.drift > 0) {
      const k = f.drift;
      land.x += Math.round((Math.random() - 0.5) * 6 * k);
      land.y += Math.round((Math.random() - 0.5) * 6 * k);
      land.z += Math.round((Math.random() - 0.5) * 6 * k);
      land.year += Math.round((Math.random() - 0.5) * Math.max(10, Math.abs(land.year) * 0.02) * k);
    }
    land.x = wrap(land.x, 0, 1000); land.y = wrap(land.y, 0, 1000); land.z = wrap(land.z, 0, 1000);
    land.year = clamp(land.year, YEAR_MIN, YEAR_MAX);
    f.landing = land;
    const env = resolveDestination(land.x, land.y, land.z, land.year);
    this.ext.build(env, { hover: this.ctl.antigrav.on });
    this.ext.setVortex(true);
    f.matTime = audio.travelLength('mat', MAT_TIME);
    audio.travel('mat', f.matTime);
    audio.vortexSound(f.matTime);
  }

  _finishMat() {
    const f = this.s.flight;
    const land = f.landing;
    this.s.previous = { ...this.s.location };
    this.s.location = { ...land };
    f.state = 'landed'; f.progress = 0;
    this.ext.setVortex(false);
    this._enterLocation(false);
    this._logVisit();
    const off = land.x !== this.s.target.x || land.y !== this.s.target.y || land.z !== this.s.target.z || land.year !== this.s.target.year;
    if (this.ctl.handbrake.index === 0) {
      this._jolt(1.2); this._damage(4, 'Rough landing');
      this.msg('Landed without the handbrake — that was bumpy! Engage it after landing.', 'warn', 5);
    }
    if (off) this.msg(`We're off course: arrived at ${this.locEnv.name}, ${formatYear(land.year)}.`, 'warn', 6);
    else this.msg(`Materialised: ${this.locEnv.name} — ${this.locEnv.sub}, ${formatYear(land.year)}.`, 'good', 6);
    this.ctl.demat.set(0, true);
    this._save();
  }

  _enterLocation(initial) {
    const l = this.s.location;
    this.locEnv = resolveDestination(l.x, l.y, l.z, l.year);
    this.s.location.name = this.locEnv.name;
    this.s.location.sub = this.locEnv.sub;
    this.s.location.rift = !!this.locEnv.rift;
    if (initial) this.ext.build(this.locEnv, { hover: this.ctl.antigrav.on });
    if (this.locEnv.rift) this.msg('Temporal rift detected — deploy the artron collector to recharge fast.', 'good', 6);
  }

  _logVisit() {
    const l = this.s.location;
    this.s.visited.push({ x: l.x, y: l.y, z: l.z, year: l.year, name: this.locEnv.name, sub: this.locEnv.sub, trip: this.s.trips });
    if (this.s.visited.length > 300) this.s.visited.splice(0, this.s.visited.length - 300);
  }

  _jolt(k) { this.s.flight.joltT = Math.max(this.s.flight.joltT || 0, k); }

  _damage(amount, why) {
    const s = this.s;
    if (this.ctl.shields.on) amount *= 0.6;
    s.hull = clamp(s.hull - amount, 0, 100);
    const pi = Math.floor(Math.random() * 6);
    this.fx.sparks(this.c.panelPoint(pi, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.5), 1 + amount / 8);
    audio.sparks((Math.random() - 0.5) * 1.2, 0.8);
    this.room.flickerT = 0.6;
    this.scanner.staticBurst = 1;
    if (why) this.scanner.addLog(`DAMAGE: ${why} (−${amount.toFixed(0)}% hull)`);
    if (s.hull < 35 && !this._bellCooldown) { audio.bell(1); this._bellCooldown = 6; }
    if (s.hull <= 0 && (this.state === 'vortex')) {
      this.msg('CRITICAL FAILURE — emergency materialisation!', 'warn', 6);
      audio.explosion();
      s.hull = 22; s.flight.drift += 4;
      this.ctl.demat.set(0, true);
      this._startMat();
    }
  }

  // --------------------------------------------------------------- events
  _spawnEvent() {
    const C = this.ctl;
    const kinds = ['turbulence', 'drift', 'surge', 'gravity', 'stabiliser'];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const ev = { kind, t: 0, limit: 9, pumps: 0 };
    switch (kind) {
      case 'turbulence': ev.need = 3 + Math.floor(Math.random() * 3); ev.title = 'VORTEX TURBULENCE'; ev.text = `Pump the vortex compensator ×${ev.need} (TEMPORAL panel)`; break;
      case 'drift': {
        let band; do band = Math.floor(Math.random() * 6); while (band === C.helmic.index);
        ev.band = band; ev.title = 'HELMIC DRIFT'; ev.text = `Set the helmic regulator to ${HELMIC[band]} (TEMPORAL panel)`;
        this.c.displays.drift.setText(`BAND ${HELMIC[band]}`.slice(0, 6));
        break;
      }
      case 'surge':
        if (C.shields.on) { this.msg('Power surge absorbed by the shields.', 'good'); this._jolt(0.4); audio.sparks(0, 0.3); return; }
        ev.title = 'POWER SURGE'; ev.text = 'Raise the shields! Lift the red cover (SYSTEMS panel)'; ev.limit = 10; break;
      case 'gravity':
        if (C.antigrav.on) { this.msg('Gravity well skimmed — anti-gravitics holding.', 'good'); this._jolt(0.3); return; }
        ev.title = 'GRAVITY WELL'; ev.text = 'Engage the anti-gravitics (SYSTEMS panel)'; break;
      case 'stabiliser': {
        const on = C.stabilisers.filter((t) => t.on);
        if (!on.length) { ev.kind = 'turbulence'; ev.need = 4; ev.title = 'VORTEX TURBULENCE'; ev.text = 'Pump the vortex compensator ×4 (TEMPORAL panel)'; break; }
        const victim = on[Math.floor(Math.random() * on.length)];
        victim.set(false); audio.toggle(0, false); audio.sparks(0, 0.4);
        ev.victim = victim; ev.title = 'STABILISER TRIPPED'; ev.text = `${victim.name} tripped — flip it back on (SYSTEMS panel)`;
        break;
      }
    }
    ev.limit += this.awayExtra || 0;
    this.event = ev;
    this.s.alert = { title: ev.title, text: ev.text, time: 1 };
    audio.beep(880, 0.12, 0, 0.2, 'square'); setTimeout(() => audio.beep(660, 0.18, 0, 0.2, 'square'), 160);
    this.hud.message(`${ev.title}: ${ev.text}`, 'warn', 4);
    this.scanner.addLog(`ALERT: ${ev.title}`);
    this._jolt(0.5);
  }

  _onPump() {
    const C = this.ctl;
    C.compensator.charge = Math.min(1, C.compensator.charge + 0.25);
    if (this.event && this.event.kind === 'turbulence') {
      this.event.pumps++;
      this.s.alert.text = `Pump the vortex compensator ×${this.event.need - this.event.pumps} more`;
    } else if (this.state === 'landed') {
      // idle pumping is harmless
    }
  }

  _checkEvent() {
    const ev = this.event, C = this.ctl;
    if (!ev) return false;
    switch (ev.kind) {
      case 'turbulence': return ev.pumps >= ev.need;
      case 'drift': return C.helmic.index === ev.band;
      case 'surge': return C.shields.on;
      case 'gravity': return C.antigrav.on;
      case 'stabiliser': return ev.victim.on;
    }
    return false;
  }

  _resolveEvent(success, silent = false) {
    const ev = this.event; if (!ev) return;
    this.event = null; this.s.alert = null;
    this.c.displays.drift.setText('');
    if (silent) return;
    if (success) { audio.chirp(true); this.msg(`${ev.title.toLowerCase().replace(/^./, (m) => m.toUpperCase())} — handled.`, 'good'); }
    else {
      this.s.flight.drift += 1;
      this._damage(9 + Math.random() * 7, ev.title);
      this.msg(`${ev.title} not handled — damage taken, course drifting.`, 'warn');
      this._jolt(1);
    }
  }

  // --------------------------------------------------------------- update
  update(dt, t) {
    const s = this.s, f = s.flight, C = this.ctl;
    f.t += dt;
    if (this._bellCooldown) this._bellCooldown = Math.max(0, this._bellCooldown - dt);
    const stabOn = this.stabilisersOn;
    let shake = 0, turb = 0, engine = 0, rotorSpeed = 0;
    switch (f.state) {
      case 'landed': {
        // recharge + repairs
        const rate = C.collector.index === 1 ? (s.location.rift ? 6 : 0.9) : 0.05;
        s.artron = clamp(s.artron + rate * dt, 0, 100);
        s.hull = clamp(s.hull + 0.4 * dt, 0, 100);
        if (C.collector.index === 1 && s.artron >= 100 && !this._fullNotified) { this._fullNotified = true; this.msg('Artron reserves full.', 'good'); }
        if (s.artron < 99) this._fullNotified = false;
        break;
      }
      case 'demat': {
        const k = f.t / DEMAT_TIME;
        rotorSpeed = 0.2 + k * 0.8; engine = k; shake = 0.15 + k * 0.25;
        if (f.abort) {
          f.abort = false; f.state = 'landed';
          s.artron = clamp(s.artron + this._cost().cost * 0.5, 0, 100);
          audio.travel('mat', 3);
          break;
        }
        if (f.t >= DEMAT_TIME) {
          f.state = 'vortex'; f.t = 0;
          this.ext.setVortex(true);
          audio.rotorHum(f.duration);
          this.msg('In the vortex. Watch the scanner for alerts.', 'info', 5);
        }
        break;
      }
      case 'vortex': {
        const speed = 0.55 + C.throttle.index * 0.12;
        f.duration = Math.max(8, f.duration);
        const slow = this.event ? 0.5 : 1;
        f.progress = clamp(f.progress + (dt / f.duration) * slow * (speed / (0.55 + 3 * 0.12)), 0, 1);
        f.eta = ((1 - f.progress) * f.duration) / Math.max(0.1, slow);
        s.artron = clamp(s.artron - dt * 0.04 * (1 + C.throttle.index * 0.25), 0, 100);
        rotorSpeed = 1; engine = 1;
        const instab = (4 - stabOn) / 4;
        turb = 0.15 + instab * 0.6 + C.throttle.index * 0.04 + (this.event ? 0.35 : 0);
        shake = 0.12 + turb * 0.35;
        if (this.doorsOpen && !C.airShell.on) { shake += 0.3; s.hull = clamp(s.hull - dt * 0.6, 0, 100); }
        if (f.progress < 1) {
          this.nextEventIn -= dt * (1 + instab * 1.5 + C.throttle.index * 0.08);
          if (!this.event && this.nextEventIn <= 0) { this._spawnEvent(); this.nextEventIn = 9 + Math.random() * 8; }
        }
        if (this.event) {
          this.event.t += dt;
          s.alert.time = 1 - this.event.t / this.event.limit;
          if (this._checkEvent()) this._resolveEvent(true);
          else if (this.event.t >= this.event.limit) this._resolveEvent(false);
        }
        if (f.progress >= 1 && !f.arrivedNotified) {
          f.arrivedNotified = true;
          audio.beep(1046, 0.15); setTimeout(() => audio.beep(1318, 0.2), 170);
          this.msg('Destination reached. Push the DEMAT lever away from you to materialise.', 'good', 8);
        }
        if (f.progress >= 1) { rotorSpeed = 0.6; engine = 0.7; }
        if (s.artron <= 0) { this.msg('Artron energy exhausted! Emergency landing.', 'warn', 6); C.demat.set(0, true); this._startMat(); }
        if (f.retarget) { f.retarget = false; this.msg('Course changed mid-flight.', 'info'); f.duration += 6; f.progress *= 0.7; }
        break;
      }
      case 'mat': {
        const k = f.t / (f.matTime || MAT_TIME);
        rotorSpeed = 1 - k * 0.8; engine = 1 - k; shake = 0.2 + Math.sin(k * Math.PI) * 0.25;
        if (f.t >= (f.matTime || MAT_TIME)) { this._finishMat(); shake = 0.6; }
        break;
      }
    }
    // jolts decay
    f.joltT = Math.max(0, (f.joltT || 0) - dt * 1.6);
    f.shake = shake * (1.25 - stabOn * 0.15) + f.joltT;
    f.turbulence = turb;
    this.room.alert = this.event || s.hull < 30 ? 1 : 0;
    this.room.flicker = this.room.flickerT > 0 ? 0.35 : (s.hull < 30 ? 0.04 : 0);
    this.room.flickerT = Math.max(0, (this.room.flickerT || 0) - dt);
    this.c.rotor.speed = rotorSpeed;
    this.c.rotor.danger = this.event || s.hull < 30 ? 0.7 + Math.sin(t * 6) * 0.3 : 0;
    C.compensator.charge = Math.max(0, C.compensator.charge - dt * 0.08);
    audio.setEngine(engine, turb * (f.state === 'vortex' ? 1 : 0) + f.joltT * 0.5, 0.35 + rotorSpeed * 0.35);
    audio.setAmbience(this.humLevel, f.state === 'landed' ? 260 : 400);
    const doorOpen = this.outside ? 1 : this.room.doors.open * (this.inWing ? 0.08 : 1);
    if (this.outside) audio.setAmbience(this.humLevel * 0.25, 200);
    audio.setExterior(doorOpen, f.state === 'vortex' || f.state === 'mat' && f.t < (f.matTime || MAT_TIME) * 0.9 ? { vortex: 0.9, gust: 0.4, wind: 0.5 } : this.ext.env?.audio || {});
    this._updateConsoleIndicators(t);
  }

  _updateConsoleIndicators() {
    const s = this.s, C = this.ctl, L = this.c.lamps, G = this.c.gauges, D = this.c.displays;
    const blockers = this.state === 'landed' ? this.takeoffBlockers() : [];
    L.ready.set(this.state === 'landed' && blockers.length === 0 ? 'on' : (this.state === 'vortex' && s.flight.progress >= 1 ? 'blink' : 'off'));
    L.brake.set(C.handbrake.index === 1 ? 'on' : 'off');
    L.door.set(this.doorsOpen ? (this.state === 'landed' ? 'on' : 'fast') : 'off');
    const { cost } = this._cost();
    L.fuel.set(s.artron < 15 ? 'fast' : (this.state === 'landed' && cost > s.artron ? 'blink' : 'off'));
    L.alarm.set(this.event ? 'fast' : s.hull < 30 ? 'blink' : 'off');
    C.stabilisers.forEach((tg, i) => L.stab[i].set(tg.on ? 'on' : 'blink', tg.on ? 0x3cff6a : 0xff3020));
    L.shields.set(C.shields.on ? 'on' : 'off');
    L.antigrav.set(C.antigrav.on ? 'on' : 'off');
    L.navLock.set(this.state === 'vortex' ? 'blink' : 'on');
    L.turb.set(this.event ? 'fast' : 'off');
    L.gravity.set(C.gravity.on ? 'on' : 'blink', C.gravity.on ? 0x3cff6a : 0xff3020);
    L.airShell.set(C.airShell.on ? 'on' : 'off');
    G.artron.set(s.artron / 100);
    G.hull.set(s.hull / 100);
    G.flux.set(this.state === 'vortex' ? 0.3 + s.flight.turbulence * 0.6 : this.state === 'landed' ? 0.02 : 0.25);
    G.flux.jitter = this.state === 'vortex' ? 1 + s.flight.turbulence * 3 : 0.2;
    G.artron.jitter = 0.2; G.hull.jitter = s.hull < 30 ? 1.5 : 0.1;
    const label = { landed: 'LANDED', demat: 'DEMAT', vortex: s.flight.progress >= 1 ? 'ARRIVED' : 'IN FLIGHT', mat: 'MATERIAL.' }[this.state];
    D.status.setText(label.padEnd(10, ' ').slice(0, 10));
    D.drift.flicker = this.event?.kind === 'drift' ? 0.3 : 0;
  }

  // State snapshot for scanner + HUD
  snapshot() {
    const s = this.s, C = this.ctl;
    const { d, cost } = this._cost();
    return {
      location: { ...s.location, name: this.locEnv.name, sub: this.locEnv.sub, rift: s.location.rift },
      target: s.target, targetPreview: this.targetPreview, distance: d, cost,
      artron: s.artron, hull: s.hull, flight: { ...s.flight, state: this.state },
      stabilisersOn: this.stabilisersOn, shields: C.shields.on, antigrav: C.antigrav.on, handbrake: C.handbrake.index === 1,
      doorsOpen: this.doorsOpen, helmic: C.helmic.index, throttle: C.throttle.index, collector: C.collector.index === 1,
      scannerPower: C.scannerPower.on, gravity: C.gravity.on,
      alert: s.alert, blockers: this.state === 'landed' ? this.takeoffBlockers() : [],
    };
  }
}
