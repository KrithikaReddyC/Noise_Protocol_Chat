'use client';

import React, { useContext, useEffect, useRef, useState } from 'react';
import { Preferences } from './preferences';
import { useMotionPreferences } from './motion';

// The fallback is the same composition as the WebGL artwork. It is also the
// deliberate low-power/reduced-effects experience, rather than an empty canvas.
function PrismStill() {
  return (
    <svg className="prism-still" viewBox="0 0 600 560" fill="none" aria-hidden="true">
      <defs>
        <linearGradient
          id="prism-cyan"
          x1="175"
          y1="95"
          x2="449"
          y2="450"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#dce7f5" />
          <stop offset=".28" stopColor="#8ba9ce" />
          <stop offset=".48" stopColor="#f3f6fb" />
          <stop offset=".68" stopColor="#456891" />
          <stop offset="1" stopColor="#b8c8df" />
        </linearGradient>
        <linearGradient
          id="prism-coral"
          x1="422"
          y1="118"
          x2="183"
          y2="425"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#e4c29c" />
          <stop offset=".3" stopColor="#b77c4d" />
          <stop offset=".56" stopColor="#f4e0c5" />
          <stop offset=".8" stopColor="#865333" />
          <stop offset="1" stopColor="#cea77c" />
        </linearGradient>
        <linearGradient
          id="prism-edge"
          x1="168"
          y1="80"
          x2="464"
          y2="440"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#fff" stopOpacity=".95" />
          <stop offset=".52" stopColor="#fff" stopOpacity=".05" />
          <stop offset="1" stopColor="#e5ecf7" stopOpacity=".8" />
        </linearGradient>
        <filter id="prism-shadow" x="0" y="0" width="600" height="560" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="22" stdDeviation="15" floodColor="#292d35" floodOpacity=".16" />
        </filter>
      </defs>
      <g filter="url(#prism-shadow)">
        <path
          d="M227 115C286 77 387 122 425 191C464 262 440 381 369 425C309 462 208 417 170 348C131 277 156 159 227 115Z"
          stroke="url(#prism-cyan)"
          strokeWidth="57"
        />
        <path
          d="M411 150C454 194 417 299 351 359C280 424 193 425 157 384C116 339 152 238 221 177C290 116 375 109 411 150Z"
          stroke="url(#prism-coral)"
          strokeWidth="28"
        />
        <path
          d="M227 115C286 77 387 122 425 191C464 262 440 381 369 425"
          stroke="url(#prism-edge)"
          strokeWidth="8"
        />
        <path
          d="M174 339C156 288 165 223 193 181"
          stroke="#e3ebf7"
          strokeOpacity=".7"
          strokeWidth="9"
          strokeLinecap="round"
        />
        <path
          d="M403 148C429 179 422 225 396 269"
          stroke="#f4e5d2"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

export default function PrismScene() {
  const host = useRef(null),
    controls = useRef(null),
    pointerBounds = useRef(null);
  const { theme } = useContext(Preferences),
    { depthEnabled } = useMotionPreferences();
  const [inView, setInView] = useState(false),
    [ready, setReady] = useState(false),
    [failed, setFailed] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
      rootMargin: '80px',
    });
    if (host.current) observer.observe(host.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    // Touch, reduced motion, low-core devices and hidden tabs use the still.
    if (!depthEnabled || !inView || failed || !host.current) return;
    let cancelled = false,
      cleanup = () => {};
    setReady(false);
    async function mount() {
      try {
        const T = await import('three');
        if (cancelled || !host.current) return;
        const element = host.current,
          dark = theme === 'dark';
        const renderer = new T.WebGLRenderer({
          alpha: true,
          antialias: true,
          powerPreference: 'low-power',
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.toneMapping = T.ACESFilmicToneMapping;
        renderer.toneMappingExposure = dark ? 1.1 : 1.0;
        renderer.setClearColor(0x000000, 0);
        renderer.domElement.setAttribute('aria-hidden', 'true');
        renderer.domElement.className = 'prism-canvas';
        element.appendChild(renderer.domElement);

        // Register disposal before allocating more GPU resources, including
        // partial initialization failures (shader/texture allocation).
        const disposers = [
          () => {
            renderer.dispose();
            renderer.forceContextLoss();
            renderer.domElement.remove();
          },
        ];
        cleanup = () => {
          controls.current = null;
          pointerBounds.current = null;
          for (const dispose of disposers.splice(0).reverse()) {
            try {
              dispose();
            } catch {
              /* Continue releasing other resources. */
            }
          }
        };
        const scene = new T.Scene();
        const camera = new T.PerspectiveCamera(35, 1, 0.1, 50);
        camera.position.set(0, 0.1, 8.1);
        const group = new T.Group();
        scene.add(group);
        // A tiny studio environment gives true physical transmission something
        // to refract. All lighting is generated locally; no remote HDR requests.
        const room = new T.Scene();
        room.background = new T.Color(dark ? '#202630' : '#4d535e');
        function softbox(color, intensity, x, y, z, sx, sy, sz) {
          const geometry = new T.BoxGeometry(sx, sy, sz);
          const material = new T.MeshBasicMaterial({
            color: new T.Color(color).multiplyScalar(intensity),
          });
          const mesh = new T.Mesh(geometry, material);
          mesh.position.set(x, y, z);
          room.add(mesh);
          disposers.push(() => {
            geometry.dispose();
            material.dispose();
          });
        }
        softbox('#ffffff', 5, -4, 4, 2, 1.2, 8, 3);
        softbox('#abc4e7', 4, 5, 0, 1, 2, 7, 2);
        softbox('#d3a46e', 3, 0, -4, -1, 7, 1, 3);
        softbox('#ffffff', 4, 0, 3, -5, 8, 2, 1);
        const pmrem = new T.PMREMGenerator(renderer);
        disposers.push(() => pmrem.dispose());
        const environment = pmrem.fromScene(room, 0.08, 0.1, 50);
        disposers.push(() => environment.dispose());
        scene.environment = environment.texture;
        scene.add(new T.HemisphereLight(0xe5eaf2, 0x2e3543, 1.5));
        const key = new T.DirectionalLight(0xffffff, 3.5);
        key.position.set(-3, 5, 5);
        scene.add(key);
        const coralLight = new T.PointLight(0xc58d58, 20, 12);
        coralLight.position.set(3, -2, 3);
        scene.add(coralLight);

        // Sweep an elliptical section along a subtly squared, twisting loop.
        // Unlike a stock torus, the section broadens and turns as it travels.
        function ribbonGeometry(radius, width, depth, twist = 0) {
          const segments = 144,
            sides = 16,
            vertices = [],
            indices = [];
          for (let i = 0; i <= segments; i++) {
            const t = (i / segments) * Math.PI * 2;
            const shape = 1 + 0.055 * Math.cos(4 * t);
            const cx = Math.cos(t) * radius * shape;
            const cy = Math.sin(t) * radius * 1.1 * shape;
            const cz = Math.sin(2 * t) * twist;
            const turn = 0.18 * Math.sin(t * 2);
            for (let j = 0; j <= sides; j++) {
              const p = (j / sides) * Math.PI * 2;
              const crossX = Math.cos(p) * width * (1 + 0.15 * Math.sin(t));
              const crossZ = Math.sin(p) * depth;
              const radial = crossX * Math.cos(turn) - crossZ * Math.sin(turn);
              const z = crossX * Math.sin(turn) + crossZ * Math.cos(turn);
              vertices.push(cx + Math.cos(t) * radial, cy + Math.sin(t) * radial, cz + z);
              if (i < segments && j < sides) {
                const a = i * (sides + 1) + j,
                  b = a + sides + 1;
                indices.push(a, b, a + 1, b, b + 1, a + 1);
              }
            }
          }
          const geometry = new T.BufferGeometry();
          geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
          geometry.setIndex(indices);
          geometry.computeVertexNormals();
          // Weld normals across both closed seams without merging UV-free
          // vertices. The glass must not reveal a manufactured-looking join.
          const normals = geometry.getAttribute('normal');
          function smoothPair(a, b) {
            const normal = new T.Vector3(
              normals.getX(a) + normals.getX(b),
              normals.getY(a) + normals.getY(b),
              normals.getZ(a) + normals.getZ(b),
            ).normalize();
            normals.setXYZ(a, normal.x, normal.y, normal.z);
            normals.setXYZ(b, normal.x, normal.y, normal.z);
          }
          for (let i = 0; i <= segments; i++) smoothPair(i * (sides + 1), i * (sides + 1) + sides);
          for (let j = 0; j <= sides; j++) smoothPair(j, segments * (sides + 1) + j);
          return geometry;
        }
        const cyanGeometry = ribbonGeometry(1.38, 0.28, 0.24, 0.1);
        disposers.push(() => cyanGeometry.dispose());
        const glass = new T.MeshPhysicalMaterial({
          color: dark ? '#8daed6' : '#7699c3',
          metalness: 0.15,
          roughness: 0.1,
          transmission: 0.63,
          thickness: 1.4,
          ior: 1.55,
          clearcoat: 1,
          clearcoatRoughness: 0.08,
          iridescence: 0.55,
          iridescenceIOR: 1.35,
          iridescenceThicknessRange: [100, 390],
          envMapIntensity: 1.1,
          attenuationColor: new T.Color('#516e95'),
          attenuationDistance: 3,
          side: T.DoubleSide,
        });
        disposers.push(() => glass.dispose());
        const cyan = new T.Mesh(cyanGeometry, glass);
        cyan.rotation.set(0.1, -0.52, -0.32);
        group.add(cyan);
        const coralGeometry = ribbonGeometry(1.25, 0.13, 0.11, 0.06);
        disposers.push(() => coralGeometry.dispose());
        const ceramic = new T.MeshPhysicalMaterial({
          color: '#b88350',
          metalness: 0.68,
          roughness: 0.2,
          clearcoat: 1,
          clearcoatRoughness: 0.12,
          envMapIntensity: 1.2,
          iridescence: 0.2,
          iridescenceThicknessRange: [100, 230],
        });
        disposers.push(() => ceramic.dispose());
        const coral = new T.Mesh(coralGeometry, ceramic);
        coral.rotation.set(1.2, 0.35, -0.57);
        coral.position.set(-0.1, -0.02, 0.06);
        group.add(coral);
        group.rotation.set(-0.1, 0.1, -0.08);
        group.position.y = 0.13;
        group.scale.setScalar(1.12);

        let frame = 0,
          last = 0,
          elapsed = 0,
          intro = true,
          active = true;
        const target = { x: 0, y: 0 },
          current = { x: 0, y: 0 };
        const resize = () => {
          pointerBounds.current = null;
          const { width, height } = element.getBoundingClientRect();
          renderer.setSize(width, height, false);
          camera.aspect = width / Math.max(height, 1);
          camera.position.z = width < 420 ? 8.8 : 8.1;
          camera.updateProjectionMatrix();
          schedule();
        };
        function render(now) {
          frame = 0;
          if (!active || cancelled) return;
          const delta = Math.min((now - (last || now)) / 1000, 0.05);
          last = now;
          elapsed += delta;
          current.x += (target.x - current.x) * 0.13;
          current.y += (target.y - current.y) * 0.13;
          const progress = intro ? Math.min(elapsed / 1.6, 1) : 1;
          const entrance = Math.pow(1 - progress, 3);
          group.rotation.x = -0.1 + current.y * 0.16 + entrance * 0.16;
          group.rotation.y = 0.1 + current.x * 0.24 - entrance * 0.48;
          group.rotation.z = -0.08 + entrance * 0.1;
          group.position.y = 0.13 - entrance * 0.22;
          renderer.render(scene, camera);
          if (progress === 1) intro = false;
          if (intro || Math.abs(current.x - target.x) + Math.abs(current.y - target.y) > 0.002)
            schedule();
        }
        function schedule() {
          if (!frame && active && !cancelled) frame = requestAnimationFrame(render);
        }
        controls.current = {
          move(x, y) {
            target.x = x;
            target.y = y;
            schedule();
          },
          reset() {
            target.x = 0;
            target.y = 0;
            schedule();
          },
        };
        const observer = new ResizeObserver(resize);
        observer.observe(element);
        const lost = (event) => {
          event.preventDefault();
          active = false;
          setReady(false);
          setFailed(true);
        };
        renderer.domElement.addEventListener('webglcontextlost', lost);
        disposers.push(() => {
          active = false;
          cancelAnimationFrame(frame);
          observer.disconnect();
          renderer.domElement.removeEventListener('webglcontextlost', lost);
        });
        resize();
        renderer.render(scene, camera);
        if (!cancelled) setReady(true);
      } catch {
        cleanup();
        if (!cancelled) setFailed(true);
      }
    }
    mount();
    return () => {
      cancelled = true;
      cleanup();
      setReady(false);
    };
  }, [depthEnabled, inView, theme, failed]);

  return (
    <div
      className="prism-scene"
      ref={host}
      data-renderer={ready && depthEnabled ? 'webgl' : 'still'}
      onPointerEnter={(event) => {
        if (depthEnabled && event.pointerType !== 'touch')
          pointerBounds.current = event.currentTarget.getBoundingClientRect();
      }}
      onPointerMove={(event) => {
        if (!depthEnabled || event.pointerType === 'touch') return;
        const rect = pointerBounds.current;
        if (!rect) return;
        controls.current?.move(
          ((event.clientX - rect.left) / rect.width - 0.5) * 2,
          ((event.clientY - rect.top) / rect.height - 0.5) * 2,
        );
      }}
      onPointerLeave={() => {
        pointerBounds.current = null;
        controls.current?.reset();
      }}
      aria-hidden="true"
    >
      <PrismStill />
    </div>
  );
}
