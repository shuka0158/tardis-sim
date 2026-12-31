// Emissive character displays: nixie-tube and VFD style readouts drawn on canvas.
import * as THREE from 'three';

export class Display {
  constructor(mats, { chars = 6, style = 'nixie', width = 0.2, height = 0.05, label = '' } = {}) {
    this.chars = chars; this.style = style; this.text = null; this.label = label;
    const pxPerChar = style === 'nixie' ? 64 : 48;
    this.canvas = document.createElement('canvas');
    this.canvas.width = chars * pxPerChar + 16; this.canvas.height = style === 'nixie' ? 128 : 80;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.root = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.016, 0.014, height + 0.016), mats.brassDark);
    frame.position.y = 0.007; frame.castShadow = true; this.root.add(frame);
    this.mat = new THREE.MeshStandardMaterial({ map: this.tex, emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: 2.2, roughness: 0.15, metalness: 0 });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), this.mat);
    face.rotation.x = -Math.PI / 2; face.position.y = 0.0142; this.root.add(face);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mats.glass);
    glass.rotation.x = -Math.PI / 2; glass.position.y = 0.0155; this.root.add(glass);
    this.flicker = 0;
    this.setText(''.padStart(chars, ' '));
  }
  setText(text) {
    text = String(text).slice(0, this.chars).padStart(this.chars, ' ');
    if (text === this.text) return;
    this.text = text;
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height;
    ctx.fillStyle = '#050302'; ctx.fillRect(0, 0, W, H);
    const cw = (W - 16) / this.chars;
    for (let i = 0; i < this.chars; i++) {
      const x = 8 + i * cw;
      const ch = text[i];
      if (this.style === 'nixie') {
        // tube glass + mesh
        const g = ctx.createLinearGradient(x, 0, x + cw, 0);
        g.addColorStop(0, '#120a06'); g.addColorStop(0.5, '#24160d'); g.addColorStop(1, '#120a06');
        ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(x + 3, 6, cw - 6, H - 12, 14); ctx.fill();
        ctx.strokeStyle = 'rgba(255,170,90,0.08)'; ctx.lineWidth = 1;
        for (let k = 12; k < H - 10; k += 6) { ctx.beginPath(); ctx.moveTo(x + 6, k); ctx.lineTo(x + cw - 6, k); ctx.stroke(); }
        // unlit cathode ghosts
        ctx.font = `${H * 0.62}px "Courier New", monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(120,80,50,0.16)'; ctx.fillText('8', x + cw / 2, H / 2 + 4);
        if (ch !== ' ') {
          ctx.shadowColor = '#ff6a10'; ctx.shadowBlur = 18;
          ctx.fillStyle = '#ffb060'; ctx.fillText(ch, x + cw / 2, H / 2 + 4);
          ctx.shadowBlur = 6; ctx.fillStyle = '#ffe2b8'; ctx.fillText(ch, x + cw / 2, H / 2 + 4);
          ctx.shadowBlur = 0;
        }
      } else {
        ctx.font = `bold ${H * 0.7}px "Courier New", monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(40,255,220,0.08)'; ctx.fillText('8', x + cw / 2, H / 2 + 2);
        if (ch !== ' ') {
          ctx.shadowColor = '#22ffd8'; ctx.shadowBlur = 14; ctx.fillStyle = '#9ffff0';
          ctx.fillText(ch, x + cw / 2, H / 2 + 2); ctx.shadowBlur = 0;
        }
      }
    }
    this.tex.needsUpdate = true;
  }
  update(dt, t) {
    this.mat.emissiveIntensity = 2.2 + Math.sin(t * 60) * 0.05 - this.flicker * (Math.random() * 2);
  }
}
