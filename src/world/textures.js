import * as THREE from 'three';

/**
 * Generates crisp, 100% offline procedural CanvasTextures for authentic
 * RuneLite 117 HD surface detail (stone bricks, weathered timber, roof
 * shingles, cobblestone paths, and grass micro-variation).
 */

function makeCanvasTexture(size, drawFn, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createWorldTextures() {
  const stoneWall = makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#5a5854';
      ctx.fillRect(0, 0, s, s);
      const rows = 8;
      const rowH = s / rows;
      for (let r = 0; r < rows; r++) {
        const cols = 4;
        const colW = s / cols;
        const offset = (r % 2) * (colW * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * colW + offset;
          const y = r * rowH;
          const v = 92 + ((r * 37 + c * 53) % 28);
          const warm = (r * 19 + c * 11) % 10;
          ctx.fillStyle = `rgb(${v + warm}, ${v + warm - 3}, ${v - 8})`;
          ctx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
          // subtle bevel highlight
          ctx.fillStyle = 'rgba(255,248,230,0.12)';
          ctx.fillRect(x + 2, y + 2, colW - 4, 3);
          ctx.fillStyle = 'rgba(0,0,0,0.22)';
          ctx.fillRect(x + 2, y + rowH - 4, colW - 4, 2);
        }
      }
      // Subtle moss specks
      for (let i = 0; i < 65; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(65, 102, 42, 0.28)' : 'rgba(30, 28, 25, 0.2)';
        ctx.fillRect((i * 73) % s, (i * 41) % s, 5, 4);
      }
    },
    2,
    1
  );

  const timber = makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#5a3a21';
      ctx.fillRect(0, 0, s, s);
      const planks = 6;
      const ph = s / planks;
      for (let p = 0; p < planks; p++) {
        const y = p * ph;
        const shade = (p * 17) % 18;
        ctx.fillStyle = `rgb(${84 + shade}, ${54 + Math.floor(shade * 0.7)}, ${31 + Math.floor(shade * 0.4)})`;
        ctx.fillRect(0, y + 2, s, ph - 3);
        ctx.strokeStyle = 'rgba(35,18,6,0.35)';
        ctx.lineWidth = 2;
        for (let g = 0; g < 5; g++) {
          ctx.beginPath();
          ctx.moveTo(0, y + 7 + g * 7);
          ctx.bezierCurveTo(s * 0.3, y + 4 + g * 7, s * 0.7, y + 10 + g * 7, s, y + 6 + g * 7);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(18,10,4,0.65)';
        ctx.fillRect(0, y, s, 2);
      }
    },
    1,
    1
  );

  const roofTile = makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#5b2a1f';
      ctx.fillRect(0, 0, s, s);
      const rows = 8;
      const rh = s / rows;
      const cols = 6;
      const cw = s / cols;
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * cw + off;
          const y = r * rh;
          const v = (r * 23 + c * 31) % 24;
          ctx.fillStyle = `rgb(${112 + v}, ${50 + Math.floor(v * 0.5)}, ${36 + Math.floor(v * 0.4)})`;
          ctx.fillRect(x + 2, y + 2, cw - 3, rh - 3);
          ctx.fillStyle = 'rgba(0,0,0,0.28)';
          ctx.fillRect(x + 2, y + rh - 4, cw - 3, 3);
        }
      }
    },
    2,
    2
  );

  const plaster = makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#dfd0b0';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 400; i++) {
        const x = (i * 97) % s;
        const y = (i * 53) % s;
        ctx.fillStyle = i % 2 ? 'rgba(120,95,65,0.08)' : 'rgba(255,250,235,0.1)';
        ctx.fillRect(x, y, 8, 8);
      }
      // Tudor dark timber crossbeams
      ctx.fillStyle = '#472d18';
      ctx.fillRect(0, 0, s, 18);
      ctx.fillRect(0, s - 18, s, 18);
      ctx.fillRect(0, 0, 18, s);
      ctx.fillRect(s - 18, 0, 18, s);
      ctx.fillRect(s * 0.5 - 8, 0, 16, s);
    },
    1,
    1
  );

  const grassDetail = makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#d8e4c8';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 900; i++) {
        const x = (i * 131 + (i % 7) * 19) % s;
        const y = (i * 89 + (i % 5) * 23) % s;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,220,0.18)' : 'rgba(30,55,15,0.16)';
        ctx.fillRect(x, y, 2, 6);
      }
    },
    14,
    14
  );

  return { stoneWall, timber, roofTile, plaster, grassDetail };
}
