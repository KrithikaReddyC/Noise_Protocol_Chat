import React, { useEffect, useRef } from 'react';
import { motion, useMotionValue, useSpring } from 'motion/react';
import { springs, useMotionPreferences } from './motion';
import './material.css';

// The native button is the fixed hit target. Only its decorative light moves.
export function MaterialButton({
  children,
  className = '',
  onPointerEnter,
  onPointerMove,
  onPointerLeave,
  ...props
}) {
  const { depthEnabled } = useMotionPreferences();
  const bounds = useRef(null),
    x = useMotionValue(0),
    y = useMotionValue(0),
    light = useMotionValue(0);
  const lightX = useSpring(x, springs.optical),
    lightY = useSpring(y, springs.optical),
    opacity = useSpring(light, springs.optical);
  const reset = () => {
    bounds.current = null;
    x.set(0);
    y.set(0);
    light.set(0);
  };
  useEffect(() => {
    if (!depthEnabled) {
      bounds.current = null;
      x.jump(0);
      y.jump(0);
      light.jump(0);
      lightX.jump(0);
      lightY.jump(0);
      opacity.jump(0);
    }
  }, [depthEnabled, x, y, light, lightX, lightY, opacity]);
  return (
    <button
      type="button"
      {...props}
      className={`material-card ${className}`}
      data-material-depth={depthEnabled}
      onPointerEnter={(event) => {
        if (depthEnabled && !props.disabled && event.pointerType !== 'touch') {
          bounds.current = event.currentTarget.getBoundingClientRect();
          light.set(0.7);
        }
        onPointerEnter?.(event);
      }}
      onPointerMove={(event) => {
        if (depthEnabled && bounds.current && event.pointerType !== 'touch') {
          const b = bounds.current;
          x.set(((event.clientX - b.left) / b.width - 0.5) * b.width * 0.65);
          y.set(((event.clientY - b.top) / b.height - 0.5) * b.height * 0.7);
        }
        onPointerMove?.(event);
      }}
      onPointerLeave={(event) => {
        reset();
        onPointerLeave?.(event);
      }}
    >
      <span className="material-light-window" aria-hidden="true">
        <motion.span className="material-card-light" style={{ x: lightX, y: lightY, opacity }} />
      </span>
      {children}
    </button>
  );
}
