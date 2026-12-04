'use client';

import React, { useEffect, useRef } from 'react';
import { motion, useMotionValue, useSpring } from 'motion/react';
import { springs, useMotionPreferences } from './motion';

// The static outer hit region never moves. Pointer tracking writes MotionValues,
// so it does not rerender React or change a button's click target.
export function SurfaceTilt({ children, className = '', strength = 3 }) {
  const { depthEnabled } = useMotionPreferences();
  const bounds = useRef(null);
  const x = useMotionValue(0),
    y = useMotionValue(0),
    light = useMotionValue(0);
  const rotateX = useSpring(x, springs.optical),
    rotateY = useSpring(y, springs.optical);
  const lightX = useSpring(0, springs.optical),
    lightY = useSpring(0, springs.optical);
  const reset = () => {
    x.set(0);
    y.set(0);
    light.set(0);
    lightX.set(0);
    lightY.set(0);
    bounds.current = null;
  };
  useEffect(() => {
    if (!depthEnabled) {
      x.jump(0);
      y.jump(0);
      rotateX.jump(0);
      rotateY.jump(0);
      light.jump(0);
      lightX.jump(0);
      lightY.jump(0);
    }
  }, [depthEnabled, x, y, rotateX, rotateY, light, lightX, lightY]);
  return (
    <div
      className={`optical-hit-region ${className}`}
      data-depth-enabled={depthEnabled}
      onPointerEnter={(event) => {
        if (depthEnabled && event.pointerType !== 'touch') {
          bounds.current = event.currentTarget.getBoundingClientRect();
          light.set(0.55);
        }
      }}
      onPointerMove={(event) => {
        if (!depthEnabled || event.pointerType === 'touch' || !bounds.current) return;
        const b = bounds.current;
        const px = (event.clientX - b.left) / b.width - 0.5;
        const py = (event.clientY - b.top) / b.height - 0.5;
        x.set(-py * strength * 2);
        y.set(px * strength * 2);
        lightX.set(px * 90);
        lightY.set(py * 60);
      }}
      onPointerLeave={reset}
    >
      <motion.div
        className="optical-plane"
        style={{ rotateX, rotateY, transformPerspective: 1400 }}
      >
        {children}
        <motion.span
          className="optical-reflection"
          aria-hidden="true"
          style={{ x: lightX, y: lightY, opacity: light }}
        />
      </motion.div>
    </div>
  );
}
