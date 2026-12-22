این اسکیل به صورت کامل و \*\*کاملاً مستقل (Self-Contained)\*\* طراحی شده است؛ یعنی ایجنت شما بدون نیاز به باز کردن هیچ سایت یا داکیومنت خارجی، می‌داند چه زمانی از کدام کتابخانه استفاده کند، چطور آن را نصب کند و کد دقیق و استاندارد آن را بنویسد.



می‌توانید متن زیر را مستقیماً در فایل اسکیل ایجنت خود (مثلاً `SKILL.md` یا `.cursorrules` / `AGENTS.md`) قرار دهید:



```markdown

\---

name: web-animation-specialist

description: Self-contained guide and code patterns for implementing production-ready web animations using Motion (Framer Motion), Anime.js, and Lottie Web. Use whenever adding UI transitions, micro-interactions, scroll effects, SVG/timeline animations, or vector JSON animations.

\---



\# Web Animation Specialist Skill



You do NOT have web access. Rely strictly on the APIs, installation commands, and patterns provided in this skill. Always check the project's `package.json` first to see which framework and libraries are already installed before adding new packages.



\## 1. Decision Matrix (When to use which library?)



| Scenario / Goal | Best Library | Why |

| :--- | :--- | :--- |

| React UI transitions, hover/tap, modals, page/route transitions, layout morphing (`layoutId`), scroll-linked React UI | \*\*Motion\*\* (`motion`) | Native React lifecycle (`AnimatePresence`), physics-based springs, GPU-accelerated layout animations. |

| Vanilla JS or framework-agnostic complex timelines, SVG path drawing/morphing, staggered grids, kinetic typography, number counters | \*\*Anime.js\*\* (`animejs`) | Lightweight, powerful timeline control, precise easing, great for SVG and multi-element staggers. |

| Complex vector illustrations, animated icons, loading spinners, onboarding graphics exported from After Effects as `.json` | \*\*Lottie Web\*\* (`lottie-web`) | Plays exact designer-crafted JSON animations cleanly at any resolution with playback control. |



\*\*Rule of Thumb:\*\*

\- Do \*\*not\*\* mix all three unnecessarily in one component.

\- Use \*\*Motion\*\* for React UI state \& interaction.

\- Use \*\*Anime.js\*\* for procedural SVG/DOM choreography.

\- Use \*\*Lottie Web\*\* only when rendering a `.json` Lottie asset.



\---



\## 2. Motion (formerly Framer Motion)



\### Installation

```bash

npm install motion

```

\*(In React projects, import from `motion/react`. In Vanilla JS, import from `motion`.)\*



\### Core React Patterns



\#### A. Basic Mount, Hover \& Tap Animation

```tsx

import { motion } from "motion/react";



export function AnimatedCard({ children }: { children: React.ReactNode }) {

&#x20; return (

&#x20;   <motion.div

&#x20;     initial={{ opacity: 0, y: 20 }}

&#x20;     animate={{ opacity: 1, y: 0 }}

&#x20;     transition={{ duration: 0.4, ease: \[0.22, 1, 0.36, 1] }}

&#x20;     whileHover={{ scale: 1.02 }}

&#x20;     whileTap={{ scale: 0.98 }}

&#x20;     className="rounded-xl p-4"

&#x20;   >

&#x20;     {children}

&#x20;   </motion.div>

&#x20; );

}

```



\#### B. Exit Animations (Modals, Drawers, Toasts)

Always wrap conditionally rendered elements in `AnimatePresence`:

```tsx

import { AnimatePresence, motion } from "motion/react";



export function Modal({ isOpen, onClose, children }: any) {

&#x20; return (

&#x20;   <AnimatePresence>

&#x20;     {isOpen \&\& (

&#x20;       <motion.div

&#x20;         key="backdrop"

&#x20;         initial={{ opacity: 0 }}

&#x20;         animate={{ opacity: 1 }}

&#x20;         exit={{ opacity: 0 }}

&#x20;         onClick={onClose}

&#x20;         className="fixed inset-0 bg-black/50 flex items-center justify-center"

&#x20;       >

&#x20;         <motion.div

&#x20;           key="modal-content"

&#x20;           initial={{ opacity: 0, scale: 0.92, y: 12 }}

&#x20;           animate={{ opacity: 1, scale: 1, y: 0 }}

&#x20;           exit={{ opacity: 0, scale: 0.95, y: 8 }}

&#x20;           transition={{ type: "spring", stiffness: 380, damping: 30 }}

&#x20;           onClick={(e) => e.stopPropagation()}

&#x20;           className="bg-white rounded-2xl p-6 max-w-md w-full"

&#x20;         >

&#x20;           {children}

&#x20;         </motion.div>

&#x20;       </motion.div>

&#x20;     )}

&#x20;   </AnimatePresence>

&#x20; );

}

```



\#### C. Shared Layout Transition (Active Tab Indicator)

```tsx

import { motion } from "motion/react";



export function Tabs({ tabs, active, onSelect }: any) {

&#x20; return (

&#x20;   <div className="flex gap-2">

&#x20;     {tabs.map((tab: string) => (

&#x20;       <button key={tab} onClick={() => onSelect(tab)} className="relative px-4 py-2">

&#x20;         {active === tab \&\& (

&#x20;           <motion.div

&#x20;             layoutId="active-pill"

&#x20;             transition={{ type: "spring", stiffness: 450, damping: 32 }}

&#x20;             className="absolute inset-0 bg-blue-500 rounded-full -z-10"

&#x20;           />

&#x20;         )}

&#x20;         <span className={active === tab ? "text-white" : "text-gray-700"}>{tab}</span>

&#x20;       </button>

&#x20;     ))}

&#x20;   </div>

&#x20; );

}

```



\#### D. Scroll-Reveal (`whileInView`)

```tsx

<motion.section

&#x20; initial={{ opacity: 0, y: 30 }}

&#x20; whileInView={{ opacity: 1, y: 0 }}

&#x20; viewport={{ once: true, amount: "some" }}

&#x20; transition={{ duration: 0.5 }}

>

&#x20; Content

</motion.section>

```



\#### E. Staggered List

```tsx

const container = {

&#x20; hidden: { opacity: 0 },

&#x20; show: {

&#x20;   opacity: 1,

&#x20;   transition: { staggerChildren: 0.08 },

&#x20; },

};



const item = {

&#x20; hidden: { opacity: 0, y: 16 },

&#x20; show: { opacity: 1, y: 0 },

};



<motion.ul variants={container} initial="hidden" animate="show">

&#x20; {items.map((x) => (

&#x20;   <motion.li key={x.id} variants={item}>{x.title}</motion.li>

&#x20; ))}

</motion.ul>

```



\#### F. Accessibility (Reduced Motion)

Wrap the app root with:

```tsx

import { MotionConfig } from "motion/react";



<MotionConfig reducedMotion="user">

&#x20; <App/>

</MotionConfig>

```



\---



\## 3. Anime.js



\### Installation

```bash

npm install animejs

```



\### Core Patterns



\*(Note: Anime.js v4 uses named imports `{ animate, stagger, createTimeline }` from `animejs`. If the project uses v3, it uses default import `import anime from 'animejs'`.)\*



\#### A. Anime.js v4 — Staggered Elements

```ts

import { animate, stagger } from "animejs";



animate(".grid-item", {

&#x20; opacity: \[0, 1],

&#x20; translateY: \[24, 0],

&#x20; scale: \[0.95, 1],

&#x20; delay: stagger(60),

&#x20; duration: 600,

&#x20; ease: "outExpo",

});

```



\#### B. Anime.js v4 — Timeline Sequence

```ts

import { createTimeline } from "animejs";



const tl = createTimeline({ defaults: { ease: "outCubic", duration: 500 } });



tl.add(".hero-title", { opacity: \[0, 1], translateY: \[30, 0] })

&#x20; .add(".hero-subtitle", { opacity: \[0, 1], translateY: \[20, 0] }, "-=300")

&#x20; .add(".hero-cta", { opacity: \[0, 1], scale: \[0.9, 1] }, "-=200");

```



\#### C. Anime.js v4 — React Safe Usage (with Cleanup)

```tsx

import { useEffect, useRef } from "react";

import { animate, stagger } from "animejs";



export function StaggerBoxes() {

&#x20; const containerRef = useRef<HTMLDivElement>(null);



&#x20; useEffect(() => {

&#x20;   if (!containerRef.current) return;

&#x20;   const targets = containerRef.current.querySelectorAll(".box");

&#x20;   const anim = animate(targets, {

&#x20;     opacity: \[0, 1],

&#x20;     translateY: \[20, 0],

&#x20;     delay: stagger(80),

&#x20;     duration: 500,

&#x20;     ease: "outExpo",

&#x20;   });



&#x20;   return () => {

&#x20;     anim.pause();

&#x20;   };

&#x20; }, \[]);



&#x20; return (

&#x20;   <div ref={containerRef} className="flex gap-3">

&#x20;     {\[1, 2, 3, 4].map((n) => (

&#x20;       <div key={n} className="box w-12 h-12 bg-emerald-500 rounded-lg opacity-0" />

&#x20;     ))}

&#x20;   </div>

&#x20; );

}

```



\#### D. Anime.js v3 Fallback (if `package.json` has `animejs: ^3.x`)

```js

import anime from "animejs";



anime({

&#x20; targets: ".grid-item",

&#x20; translateY: \[24, 0],

&#x20; opacity: \[0, 1],

&#x20; delay: anime.stagger(60),

&#x20; duration: 600,

&#x20; easing: "easeOutExpo",

});

```



\---



\## 4. Lottie Web



\### Installation

```bash

npm install lottie-web

```



\### Core React Component (Reusable \& Memory-Safe)

Always destroy the Lottie instance on unmount to prevent duplicate SVGs and memory leaks.



```tsx

import { useEffect, useRef } from "react";

import lottie, { AnimationItem } from "lottie-web";



interface LottiePlayerProps {

&#x20; animationData?: object;

&#x20; path?: string; // e.g., "/animations/loading.json"

&#x20; loop?: boolean;

&#x20; autoplay?: boolean;

&#x20; speed?: number;

&#x20; className?: string;

}



export function LottiePlayer({

&#x20; animationData,

&#x20; path,

&#x20; loop = true,

&#x20; autoplay = true,

&#x20; speed = 1,

&#x20; className = "",

}: LottiePlayerProps) {

&#x20; const containerRef = useRef<HTMLDivElement>(null);

&#x20; const animRef = useRef<AnimationItem null |>(null);



&#x20; useEffect(() => {

&#x20;   if (!containerRef.current) return;



&#x20;   animRef.current = lottie.loadAnimation({

&#x20;     container: containerRef.current,

&#x20;     renderer: "svg", // Use "canvas" for heavy/complex animations

&#x20;     loop,

&#x20;     autoplay,

&#x20;     ...(animationData ? { animationData } : { path }),

&#x20;   });



&#x20;   animRef.current.setSpeed(speed);



&#x20;   return () => {

&#x20;     animRef.current?.destroy();

&#x20;     animRef.current = null;

&#x20;   };

&#x20; }, \[animationData, path, loop, autoplay, speed]);



&#x20; return <div ref={containerRef} className={className} />;

}

```



\### Playback Control Methods

When controlling an instance via `animRef.current`:

\- `play()` / `pause()` / `stop()`

\- `setSpeed(1.5)`

\- `setDirection(1)` (forward) or `setDirection(-1)` (reverse)

\- `goToAndPlay(frame, true)`

\- `playSegments(\[0, 30], true)`

\- `destroy()` (mandatory on cleanup)



\---



\## 5. Performance \& Best Practices Checklist

1\. \*\*Animate GPU-composited properties only:\*\* Prefer `transform` (`x`, `y`, `scale`, `rotate`) and `opacity`. Avoid animating `width`, `height`, `top`, `left`, or `margin`.

2\. \*\*Prevent Layout Shift:\*\* Reserve explicit width/height for Lottie containers and initial skeletons.

3\. \*\*Cleanup in React:\*\* Always return cleanup functions in `useEffect` for Anime.js and Lottie Web (`destroy()`).

4\. \*\*Respect `prefers-reduced-motion`:\*\* Use `<MotionConfig reducedMotion="user">` for Motion, and check `window.matchMedia('(prefers-reduced-motion: reduce)').matches` before triggering non-essential Anime.js/Lottie animations.

5\. \*\*Avoid over-animating:\*\* Keep micro-interactions snappy (`150ms–350ms`), page/modal transitions smooth (`300ms–500ms`), and never block user interaction while an animation runs.

```



