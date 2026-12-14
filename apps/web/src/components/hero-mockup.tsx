"use client";

import { useEffect, useRef, type RefObject } from "react";
import { ChevronsUpDown, Pipette } from "lucide-react";
import {
  animate,
  cubicBezier,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type MotionValue,
} from "motion/react";
import { TOOLBAR_EDGE_GAP } from "@/lib/extension-metrics";
import { PageImage, PageParagraph } from "./features/demo-canvas";
import {
  getToolbarButtonOrigin,
  getToolbarSwatchCenter,
  TOOLBAR_ACTIVE_RADIUS,
  TOOLBAR_BUTTON_SIZE,
  TOOLBAR_LENGTH,
  TOOLBAR_SWATCH_RADIUS,
  TOOLBAR_THICKNESS,
  ToolbarMockup,
} from "./toolbar-mockup";

/*
 * The hero's live mockup: Mia's portfolio, marked up as you watch. A cursor
 * picks tools and colors from the toolbar (the colors through the browser's
 * own color picker) and makes each mark in turn: the highlight, the arrow, a
 * typed note, the frame, another note, the check. The finished page holds,
 * then clears and plays again. It plays only while at least half of it is on
 * screen, and with reduced motion it shows the finished page, still.
 *
 * Everything is timed against one clock that runs 0 → LOOP seconds and wraps,
 * so the whole scene stays in step and pauses as one.
 */

type Point = readonly [number, number];
type Ease = (progress: number) => number;

// Converts the extension's real CSS pixels into mockup units. It is sized so
// the full toolbar fits the page area below the browser chrome (y 36 to 420).
const EXTENSION_SCALE = 0.54;
const MOCKUP_WIDTH = 640;
const PAGE_TOP = 36;
const PAGE_HEIGHT = 384;
const TOOLBAR_LEFT =
  MOCKUP_WIDTH - (TOOLBAR_THICKNESS + TOOLBAR_EDGE_GAP) * EXTENSION_SCALE;
const TOOLBAR_TOP =
  PAGE_TOP + (PAGE_HEIGHT - TOOLBAR_LENGTH * EXTENSION_SCALE) / 2;
const TOOLBAR_TRANSFORM = `translate(${TOOLBAR_LEFT} ${TOOLBAR_TOP}) scale(${EXTENSION_SCALE})`;

// Where a toolbar point (in toolbar pixels) lands in the mockup
function toMockup({ x, y }: { x: number; y: number }): Point {
  return [
    TOOLBAR_LEFT + x * EXTENSION_SCALE,
    TOOLBAR_TOP + y * EXTENSION_SCALE,
  ];
}

// The tools the cursor uses: each button's top-left, in toolbar pixels
type Tool = "Pencil" | "Highlighter" | "Text" | "Frame";
const TOOL_ORIGINS = Object.fromEntries(
  (["Pencil", "Highlighter", "Text", "Frame"] as const).map((tool) => [
    tool,
    getToolbarButtonOrigin(tool, "vertical"),
  ])
) as Record<Tool, { x: number; y: number }>;
const SWATCH_CENTER = getToolbarSwatchCenter("vertical");

// One pass of the animation, in seconds
const LOOP = 24.9;
// The moment everything is drawn and the cursor has gone: what reduced
// motion shows
const FINISHED = 22.7;
// The finished markup fades out before the next pass, and the color goes
// back to yellow with it
const CLEAR: [number, number] = [23.7, 24.2];

// A hand moving a mouse gets going fast and spends most of the move settling
// in; a long reach overshoots a touch and comes back
const GLIDE = cubicBezier(0.4, 0, 0.15, 1);
const REACH = cubicBezier(0.35, 0, 0.1, 1.04);
// Drawing: the highlighter sweeps on evenly with soft ends, the arrow eases
// out as it reaches the tip, the frame is dragged a hair past its size and
// pulled back, and the check is a quick flick
const EASE = {
  highlight: cubicBezier(0.65, 0, 0.35, 1),
  arrow: cubicBezier(0.45, 0, 0.25, 1),
  frame: cubicBezier(0.3, 1.25, 0.6, 1),
  check: cubicBezier(0.7, 0, 0.3, 1),
  hue: cubicBezier(0.5, 0, 0.2, 1),
} satisfies Record<string, Ease>;

// The marks, in mockup units. The notes are typed with the text tool, which
// sets them in Arial: each is its line's left end on the baseline.
const MARKUP = {
  // Under "calm interfaces"
  highlight: { x: 135, y: 136, width: 199, height: 31 },
  // One stroke: the shaft down and across to the tip, then up one barb,
  // back, and down the other
  arrow:
    "M432 108 L433 127 Q432 146 412 146.5 L346 150 L364 131.5 L346 150 L365 164",
  // Around "View work"
  box: { x: 28.5, y: 221.5, width: 111, height: 41 },
  check: "M511 295 L533 310.5 L570 269.5",
  like: { x: 380, y: 100, fontSize: 22, text: "I like this!" },
  bigger: { x: 153, y: 254, fontSize: 19, text: "make it bigger?" },
  font: "Arial, Helvetica, sans-serif",
} as const;

// The native color picker the swatch opens: Chrome's, drawn to the left of
// the toolbar with its top just above the swatch
const SWATCH_POINT = toMockup(SWATCH_CENTER);
const PICKER_WIDTH = 112;
const PICKER = {
  x: TOOLBAR_LEFT - 10 - PICKER_WIDTH,
  y: SWATCH_POINT[1] - 14.5,
  width: PICKER_WIDTH,
  height: 116,
  field: 62,
};
const HUE_SLIDER = { x: PICKER.x + 34, y: PICKER.y + 69, width: 72, height: 6 };
const hueX = (hue: number) => HUE_SLIDER.x + (HUE_SLIDER.width * hue) / 360;
const HUE_Y = HUE_SLIDER.y + HUE_SLIDER.height / 2;

// The pen's colors, as hue, saturation and lightness so a drag on the hue
// slider can pass through the colors in between
type Hsl = readonly [number, number, number];
// The color to start: the highlighter's own yellow, as it shows on the page
const YELLOW: Hsl = [51, 100, 70];
const BLUE: Hsl = [210, 68, 56];
const RED: Hsl = [2, 68, 58];
const GREEN: Hsl = [113, 53, 49];

const toolCenter = (tool: Tool) =>
  toMockup({
    x: TOOL_ORIGINS[tool].x + TOOLBAR_BUTTON_SIZE / 2,
    y: TOOL_ORIGINS[tool].y + TOOLBAR_BUTTON_SIZE / 2,
  });
const CURSOR_REST: Point = [560, 392];
const AT = {
  highlighter: toolCenter("Highlighter"),
  pencil: toolCenter("Pencil"),
  text: toolCenter("Text"),
  frame: toolCenter("Frame"),
  swatch: SWATCH_POINT,
} satisfies Record<string, Point>;
// Where a click places each note's text: just inside its first letter, at
// mid height
const noteAt = (note: { x: number; y: number; fontSize: number }): Point => [
  note.x + 2,
  note.y - note.fontSize * 0.35,
];
const NOTE_AT = { like: noteAt(MARKUP.like), bigger: noteAt(MARKUP.bigger) };
const ARROW_START: Point = [432, 108];
const CHECK_START: Point = [511, 295];
const CHECK_END: Point = [570, 269.5];
const HIGHLIGHT_MIDDLE = MARKUP.highlight.y + MARKUP.highlight.height / 2;

type Mark =
  "highlight" | "blueHue" | "arrow" | "redHue" | "frame" | "greenHue" | "check";

// The cursor's path through one pass. Each step starts where the last one
// ended and is one of: a move (an arc, eased like a hand), a drag that draws
// a mark (`mark` names it, and the mark's progress follows the cursor), or a
// trace along one of the drawn paths
type Step = {
  start: number;
  end: number;
  to: Point;
  ease?: Ease;
  mark?: Mark;
  trace?: "arrow" | "check";
};

const STEPS: Step[] = [
  // The highlighter, then a stroke across "calm interfaces"
  { start: 0.3, end: 1.0, to: AT.highlighter },
  { start: 1.25, end: 1.9, to: [MARKUP.highlight.x, HIGHLIGHT_MIDDLE + 1.5] },
  {
    start: 2.0,
    end: 2.75,
    to: [MARKUP.highlight.x + MARKUP.highlight.width, HIGHLIGHT_MIDDLE - 0.5],
    mark: "highlight",
    ease: EASE.highlight,
  },
  // Blue, from the swatch's color picker: drag the hue from the highlighter's
  // yellow to blue
  { start: 2.95, end: 3.45, to: AT.swatch },
  { start: 3.7, end: 4.05, to: [hueX(YELLOW[0]), HUE_Y] },
  {
    start: 4.15,
    end: 4.75,
    to: [hueX(BLUE[0]), HUE_Y],
    mark: "blueHue",
    ease: EASE.hue,
  },
  // The pen (the click closes the picker), in blue: the arrow
  { start: 4.85, end: 5.45, to: AT.pencil },
  { start: 5.7, end: 6.3, to: ARROW_START },
  {
    start: 6.4,
    end: 7.25,
    to: [365, 164],
    mark: "arrow",
    trace: "arrow",
    ease: EASE.arrow,
  },
  // The text tool: click above the arrow, step aside, type "I like this!"
  { start: 7.45, end: 8, to: AT.text },
  { start: 8.25, end: 8.75, to: NOTE_AT.like },
  { start: 8.9, end: 9.25, to: [NOTE_AT.like[0] + 16, NOTE_AT.like[1] + 26] },
  // Red, from the swatch's color picker: drag the hue down to red
  { start: 10.2, end: 10.75, to: AT.swatch },
  { start: 11, end: 11.35, to: [hueX(BLUE[0]), HUE_Y] },
  {
    start: 11.45,
    end: 12.05,
    to: [hueX(RED[0]), HUE_Y],
    mark: "redHue",
    ease: EASE.hue,
  },
  // The frame tool (the click closes the picker), then a frame around View
  // work
  { start: 12.25, end: 12.75, to: AT.frame },
  { start: 13, end: 13.55, to: [MARKUP.box.x, MARKUP.box.y] },
  {
    start: 13.65,
    end: 14.25,
    to: [MARKUP.box.x + MARKUP.box.width, MARKUP.box.y + MARKUP.box.height],
    mark: "frame",
    ease: EASE.frame,
  },
  // The text tool again, now red: "make it bigger?"
  { start: 14.45, end: 15, to: AT.text },
  { start: 15.25, end: 15.75, to: NOTE_AT.bigger },
  {
    start: 15.9,
    end: 16.25,
    to: [NOTE_AT.bigger[0] + 16, NOTE_AT.bigger[1] + 24],
  },
  // Green, the same way
  { start: 17.35, end: 17.85, to: AT.swatch },
  { start: 18.1, end: 18.45, to: [hueX(RED[0]), HUE_Y] },
  {
    start: 18.55,
    end: 19.05,
    to: [hueX(GREEN[0]), HUE_Y],
    mark: "greenHue",
    ease: EASE.hue,
  },
  // The pen (the click closes the picker), the check, then away
  { start: 19.25, end: 19.75, to: AT.pencil },
  { start: 20, end: 20.5, to: CHECK_START },
  {
    start: 20.55,
    end: 21,
    to: CHECK_END,
    mark: "check",
    trace: "check",
    ease: EASE.check,
  },
  { start: 21.3, end: 22, to: CURSOR_REST },
];
const CURSOR_FADE = [0, 0.25, 22, 22.4];

// The clicks: when, and the tool each one picks, if any
const CLICKS: { at: number; tool?: Tool }[] = [
  { at: 1.1, tool: "Highlighter" },
  { at: 3.55 },
  { at: 5.55, tool: "Pencil" },
  { at: 8.1, tool: "Text" },
  { at: 8.85 },
  { at: 10.85 },
  { at: 12.85, tool: "Frame" },
  { at: 15.1, tool: "Text" },
  { at: 15.85 },
  { at: 17.95 },
  { at: 19.85, tool: "Pencil" },
];
// When the picker is open
const PICKER_OPEN: [number, number][] = [
  [3.55, 5.55],
  [10.85, 12.85],
  [17.95, 19.85],
];

// The typing: when each note's text box opens (its caret appears), when the
// typing starts and ends, and when the box closes (the next click elsewhere)
type Typing = { open: number; start: number; end: number; close: number };
const TYPING: Record<"like" | "bigger", Typing> = {
  like: { open: 8.85, start: 9.15, end: 9.95, close: 10.85 },
  bigger: { open: 15.85, start: 16.15, end: 17.15, close: 17.95 },
};
// A typist's rhythm: the gaps between keystrokes vary, longer at word breaks
const RHYTHM = [1, 0.7, 1.3, 0.9, 1.1, 0.8, 1.5, 0.9, 1.2, 0.75, 1.05, 1.35];
const CARET_BLINK = 1.06;

// When each character of a note lands, spread over its typing with an
// uneven rhythm
function getKeystrokeTimes(text: string, typing: Typing) {
  const gaps = [...text].map(
    (character, index) =>
      RHYTHM[index % RHYTHM.length] * (character === " " ? 1.6 : 1)
  );
  const totalGap = gaps.reduce((sum, gap) => sum + gap, 0);
  let time = typing.start;
  return gaps.map((gap) => {
    time += (gap / totalGap) * (typing.end - typing.start);
    return time;
  });
}
const KEYSTROKES = {
  like: getKeystrokeTimes(MARKUP.like.text, TYPING.like),
  bigger: getKeystrokeTimes(MARKUP.bigger.text, TYPING.bigger),
};

const stepFor = (mark: Mark) => STEPS.find((step) => step.mark === mark)!;

// How far along a step is at a moment, eased: 0 before it starts, 1 once it
// ends
function getStepProgress(step: Step, time: number) {
  if (time <= step.start) return 0;
  if (time >= step.end) return 1;
  const linear = (time - step.start) / (step.end - step.start);
  return step.ease ? step.ease(linear) : linear;
}

// A point on a move between two points: an arc that bows out to one side, as
// a wrist pivoting does. Progress past 1 carries on along the curve, for an
// overshoot.
function getArcPoint(from: Point, to: Point, progress: number): Point {
  const deltaX = to[0] - from[0];
  const deltaY = to[1] - from[1];
  const bow = 0.12;
  // The normal, turned the same way for every move so the arcs all bow alike
  const normalX = -deltaY * bow;
  const normalY = deltaX * bow;
  const control1 = [
    from[0] + deltaX * 0.3 + normalX,
    from[1] + deltaY * 0.3 + normalY,
  ];
  const control2 = [
    from[0] + deltaX * 0.75 + normalX * 0.6,
    from[1] + deltaY * 0.75 + normalY * 0.6,
  ];
  const remaining = 1 - progress;
  const bezier = (a: number, b: number, c: number, d: number) =>
    remaining ** 3 * a +
    3 * remaining ** 2 * progress * b +
    3 * remaining * progress ** 2 * c +
    progress ** 3 * d;
  return [
    bezier(from[0], control1[0], control2[0], to[0]),
    bezier(from[1], control1[1], control2[1], to[1]),
  ];
}

const toCss = ([hue, saturation, lightness]: Hsl) =>
  `hsl(${hue} ${saturation}% ${lightness}%)`;
const mixHsl = (from: Hsl, to: Hsl, progress: number): Hsl => [
  from[0] + (to[0] - from[0]) * progress,
  from[1] + (to[1] - from[1]) * progress,
  from[2] + (to[2] - from[2]) * progress,
];

// A color as the picker's hex field shows it, in capitals
function toHex([hue, saturation, lightness]: Hsl) {
  const chroma =
    (saturation / 100) * Math.min(lightness / 100, 1 - lightness / 100);
  const channel = (offset: number) => {
    const sector = (offset + hue / 30) % 12;
    const value =
      lightness / 100 -
      chroma * Math.max(-1, Math.min(sector - 3, 9 - sector, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`.toUpperCase();
}

// The color in hand at a moment, as the swatch shows it: the highlighter's
// yellow to start, dragged to blue for the pen, then to red, then to green,
// and back to yellow as the pass clears
function getPenColor(time: number): Hsl {
  if (time >= CLEAR[1]) return YELLOW;
  const greenProgress = getStepProgress(stepFor("greenHue"), time);
  if (greenProgress > 0) return mixHsl(RED, GREEN, greenProgress);
  const redProgress = getStepProgress(stepFor("redHue"), time);
  if (redProgress > 0) return mixHsl(BLUE, RED, redProgress);
  return mixHsl(YELLOW, BLUE, getStepProgress(stepFor("blueHue"), time));
}

export function HeroMockup() {
  const svgRef = useRef<SVGSVGElement>(null);
  const arrowRef = useRef<SVGPathElement>(null);
  const checkRef = useRef<SVGPathElement>(null);
  const likeRef = useRef<SVGTextElement>(null);
  const biggerRef = useRef<SVGTextElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const isInView = useInView(svgRef, { amount: 0.5 });

  const clock = useMotionValue(0);

  useEffect(() => {
    if (shouldReduceMotion) {
      clock.set(FINISHED);
      return;
    }
    if (!isInView) return;
    // Resume from wherever the clock was left, then loop whole passes
    const resumeFrom = clock.get() % LOOP;
    let loopAnimation: ReturnType<typeof animate> | undefined;
    const firstPass = animate(clock, LOOP, {
      duration: LOOP - resumeFrom,
      ease: "linear",
      onComplete: () => {
        loopAnimation = animate(clock, [0, LOOP], {
          duration: LOOP,
          ease: "linear",
          repeat: Infinity,
        });
      },
    });
    return () => {
      firstPass.stop();
      loopAnimation?.stop();
    };
  }, [shouldReduceMotion, isInView, clock]);

  // Where the cursor is at a moment in the pass
  const getCursorPoint = (time: number): Point => {
    let from = CURSOR_REST;
    for (const step of STEPS) {
      if (time < step.start) return from;
      if (time < step.end) {
        const progress = getStepProgress(step, time);
        if (step.trace) {
          const path = (step.trace === "arrow" ? arrowRef : checkRef).current;
          if (!path) return from;
          const point = path.getPointAtLength(
            Math.min(1, progress) * path.getTotalLength()
          );
          return [point.x, point.y];
        }
        if (step.mark) {
          return [
            from[0] + (step.to[0] - from[0]) * progress,
            from[1] + (step.to[1] - from[1]) * progress,
          ];
        }
        // A move: long reaches overshoot a little
        const distance = Math.hypot(step.to[0] - from[0], step.to[1] - from[1]);
        const linear = (time - step.start) / (step.end - step.start);
        return getArcPoint(
          from,
          step.to,
          (distance > 250 ? REACH : GLIDE)(linear)
        );
      }
      from = step.to;
    }
    return from;
  };
  const cursorX = useTransform(clock, (time) => getCursorPoint(time)[0]);
  const cursorY = useTransform(clock, (time) => getCursorPoint(time)[1]);
  // A quick press at each click
  const cursorScale = useTransform(clock, (time) =>
    CLICKS.some(({ at }) => time >= at - 0.06 && time <= at + 0.12) ? 0.86 : 1
  );
  const cursorOpacity = useTransform(clock, CURSOR_FADE, [0, 1, 1, 0]);

  // The active tool switches the moment it's clicked
  const activeTileY = useTransform(clock, (time) => {
    let activeTool: Tool = "Pencil";
    for (const click of CLICKS) {
      if (time >= click.at && click.tool) activeTool = click.tool;
    }
    if (time >= CLEAR[1]) activeTool = "Pencil";
    return TOOL_ORIGINS[activeTool].y;
  });
  const penColor = useTransform(clock, (time) => toCss(getPenColor(time)));
  const penColorHex = useTransform(clock, (time) => toHex(getPenColor(time)));
  const penHue = useTransform(clock, (time) => getPenColor(time)[0]);
  const pickerFieldColor = useTransform(
    penHue,
    (hue) => `hsl(${hue} 100% 50%)`
  );
  const hueThumbX = useTransform(penHue, hueX);
  const pickerVisibility = useTransform(clock, (time) =>
    PICKER_OPEN.some(([open, close]) => time >= open && time < close)
      ? "visible"
      : "hidden"
  );

  const markupOpacity = useTransform(clock, CLEAR, [1, 0]);
  const highlightWidth = useMarkValue(
    clock,
    "highlight",
    (progress) => progress * MARKUP.highlight.width
  );
  const arrowLength = useMarkValue(clock, "arrow", (progress) => progress);
  const checkLength = useMarkValue(clock, "check", (progress) => progress);
  // A stroke of length 0 still leaves its round cap as a dot, so each stays
  // hidden until it starts
  const arrowOpacity = useStartedOpacity(clock, "arrow");
  const checkOpacity = useStartedOpacity(clock, "check");
  const frameOpacity = useStartedOpacity(clock, "frame");
  const frameWidth = useMarkValue(
    clock,
    "frame",
    (progress) => progress * MARKUP.box.width
  );
  const frameHeight = useMarkValue(
    clock,
    "frame",
    (progress) => progress * MARKUP.box.height
  );
  const frameRadius = useTransform(frameHeight, (height) =>
    Math.max(0, Math.min(6, height / 2))
  );
  const likeTyping = useTyping(clock, likeRef, "like");
  const biggerTyping = useTyping(clock, biggerRef, "bigger");

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 640 420"
      role="img"
      aria-labelledby="hero-mockup-title"
      className="border-border h-auto w-full rounded-2xl border bg-white"
    >
      <title id="hero-mockup-title">
        A portfolio webpage being marked up with Tracemark: a highlighted
        headline, an arrow with a typed note, a red frame around a button, and a
        check, drawn with the toolbar snapped to the right edge.
      </title>
      <defs>
        <filter
          id="hero-picker-shadow"
          x="-20%"
          y="-20%"
          width="140%"
          height="150%"
        >
          <feDropShadow
            dx="0"
            dy="2"
            stdDeviation="4"
            floodColor="#000000"
            floodOpacity="0.18"
          />
        </filter>
        <clipPath id="hero-picker-clip">
          <rect
            x={PICKER.x}
            y={PICKER.y}
            width={PICKER.width}
            height={PICKER.height}
            rx="6"
          />
        </clipPath>
        <linearGradient id="hero-picker-white" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="hero-picker-black" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000000" stopOpacity="0" />
          <stop offset="1" stopColor="#000000" />
        </linearGradient>
        <linearGradient id="hero-picker-hues" x1="0" y1="0" x2="1" y2="0">
          {[0, 60, 120, 180, 240, 300, 360].map((hue) => (
            <stop
              key={hue}
              offset={hue / 360}
              stopColor={`hsl(${hue} 100% 50%)`}
            />
          ))}
        </linearGradient>
        {/* Each note shows only the characters typed so far */}
        <mask id="hero-like-mask">
          <motion.rect
            x={MARKUP.like.x - 2}
            y={MARKUP.like.y - MARKUP.like.fontSize}
            height={MARKUP.like.fontSize * 1.4}
            width={likeTyping.typedWidth}
            fill="#ffffff"
          />
        </mask>
        <mask id="hero-bigger-mask">
          <motion.rect
            x={MARKUP.bigger.x - 2}
            y={MARKUP.bigger.y - MARKUP.bigger.fontSize}
            height={MARKUP.bigger.fontSize * 1.4}
            width={biggerTyping.typedWidth}
            fill="#ffffff"
          />
        </mask>
      </defs>

      {/* Browser chrome */}
      <circle cx="22" cy="18" r="5" className="fill-brand-red" />
      <circle cx="38" cy="18" r="5" className="fill-brand-yellow" />
      <circle cx="54" cy="18" r="5" className="fill-brand-green" />
      <rect
        x="80"
        y="9"
        width="420"
        height="18"
        rx="9"
        className="fill-secondary-background"
      />
      <text x="96" y="22" fontSize="10" className="fill-muted-foreground">
        miachen.design
      </text>
      <line x1="0" y1="36" x2="640" y2="36" className="stroke-border" />

      {/* The page being critiqued */}
      <g>
        <circle cx="42" cy="62" r="6" className="fill-foreground" />
        <text
          x="56"
          y="66"
          fontSize="11"
          fontWeight="600"
          className="font-secondary fill-foreground"
        >
          Mia Chen
        </text>
        {[
          { label: "Work", x: 452 },
          { label: "About", x: 490 },
          { label: "Contact", x: 534 },
        ].map((navLink) => (
          <text
            key={navLink.label}
            x={navLink.x}
            y="66"
            fontSize="10"
            className="fill-muted-foreground"
          >
            {navLink.label}
          </text>
        ))}

        {/* The highlighter goes under the text it marks */}
        <motion.rect
          x={MARKUP.highlight.x}
          y={MARKUP.highlight.y}
          height={MARKUP.highlight.height}
          width={highlightWidth}
          rx="5"
          fillOpacity="0.6"
          className="fill-brand-yellow"
          style={{ opacity: markupOpacity }}
        />
        <text
          fontSize="28"
          fontWeight="600"
          className="font-secondary fill-foreground"
        >
          <tspan x="36" y="128">
            Hi, I&apos;m Mia.
          </tspan>
          <tspan x="36" y="160">
            I design calm interfaces.
          </tspan>
        </text>

        <PageParagraph
          x={36}
          baselineY={182}
          lineHeight={13}
          fontSize={10.5}
          lines={[
            "I'm a product designer in Toronto, making tools that feel",
            "quiet, fast and kind to the people who use them. Right now",
            "I'm designing at a small studio.",
          ]}
        />

        <rect
          x="36"
          y="228"
          width="96"
          height="28"
          rx="14"
          className="fill-foreground"
        />
        <text
          x="84"
          y="246"
          fontSize="11"
          textAnchor="middle"
          className="font-secondary fill-white"
        >
          View work
        </text>

        {/*
          Portfolio work: stocksnap.io/photo/design-mockups-P6HXICOTZ5 and
          stocksnap.io/photo/office-work-42H3JH8QI5
        */}
        {[
          { x: 36, src: "/stock/portfolio-wireframes.jpg" },
          { x: 300, src: "/stock/portfolio-laptop.jpg" },
        ].map((portfolioCard) => (
          <PageImage
            key={portfolioCard.x}
            id={`hero-portfolio-${portfolioCard.x}`}
            src={portfolioCard.src}
            x={portfolioCard.x}
            y={288}
            width={250}
            height={104}
            cornerRadius={10}
          />
        ))}
      </g>

      {/* The markup, in the order it's drawn */}
      <motion.g style={{ opacity: markupOpacity }}>
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <motion.rect
            x={MARKUP.box.x}
            y={MARKUP.box.y}
            width={frameWidth}
            height={frameHeight}
            rx={frameRadius}
            strokeWidth="3"
            className="stroke-brand-red"
            style={{ opacity: frameOpacity }}
          />
          <motion.path
            ref={arrowRef}
            d={MARKUP.arrow}
            strokeWidth="5.5"
            className="stroke-brand-blue"
            style={{ pathLength: arrowLength, opacity: arrowOpacity }}
          />
          <motion.path
            ref={checkRef}
            d={MARKUP.check}
            strokeWidth="5.5"
            className="stroke-brand-green"
            style={{ pathLength: checkLength, opacity: checkOpacity }}
          />
        </g>
        {/* The notes, typed with the text tool, each with its caret while its
            box is open */}
        <g style={{ fontFamily: MARKUP.font }}>
          <text
            ref={likeRef}
            x={MARKUP.like.x}
            y={MARKUP.like.y}
            fontSize={MARKUP.like.fontSize}
            className="fill-brand-blue"
            mask="url(#hero-like-mask)"
          >
            {MARKUP.like.text}
          </text>
          <text
            ref={biggerRef}
            x={MARKUP.bigger.x}
            y={MARKUP.bigger.y}
            fontSize={MARKUP.bigger.fontSize}
            className="fill-brand-red"
            mask="url(#hero-bigger-mask)"
          >
            {MARKUP.bigger.text}
          </text>
        </g>
        <Caret
          note={MARKUP.like}
          x={likeTyping.caretX}
          opacity={likeTyping.caretOpacity}
          className="stroke-brand-blue"
        />
        <Caret
          note={MARKUP.bigger}
          x={biggerTyping.caretX}
          opacity={biggerTyping.caretOpacity}
          className="stroke-brand-red"
        />
      </motion.g>

      {/* Toolbar, snapped to the right edge, with the active tool and the
          pen's color following the cursor */}
      <ToolbarMockup id="hero-toolbar" transform={TOOLBAR_TRANSFORM}>
        <motion.rect
          x={TOOL_ORIGINS.Pencil.x}
          y={activeTileY}
          width={TOOLBAR_BUTTON_SIZE}
          height={TOOLBAR_BUTTON_SIZE}
          rx={TOOLBAR_ACTIVE_RADIUS}
          className="fill-secondary-background"
        />
      </ToolbarMockup>
      <g transform={TOOLBAR_TRANSFORM}>
        <motion.circle
          cx={SWATCH_CENTER.x}
          cy={SWATCH_CENTER.y}
          r={TOOLBAR_SWATCH_RADIUS}
          style={{ fill: penColor }}
        />
      </g>

      {/* The browser's color picker, opened from the swatch: a saturation and
          brightness field in the current hue, then the eyedropper, the color,
          the hue slider and the hex value */}
      <motion.g style={{ visibility: pickerVisibility }}>
        <rect
          x={PICKER.x}
          y={PICKER.y}
          width={PICKER.width}
          height={PICKER.height}
          rx="6"
          fill="#ffffff"
          filter="url(#hero-picker-shadow)"
        />
        <g clipPath="url(#hero-picker-clip)">
          <motion.rect
            x={PICKER.x}
            y={PICKER.y}
            width={PICKER.width}
            height={PICKER.field}
            style={{ fill: pickerFieldColor }}
          />
          <rect
            x={PICKER.x}
            y={PICKER.y}
            width={PICKER.width}
            height={PICKER.field}
            fill="url(#hero-picker-white)"
          />
          <rect
            x={PICKER.x}
            y={PICKER.y}
            width={PICKER.width}
            height={PICKER.field}
            fill="url(#hero-picker-black)"
          />
        </g>
        {/* The picked point, toward the field's bright, saturated corner */}
        <circle
          cx={PICKER.x + PICKER.width * 0.66}
          cy={PICKER.y + PICKER.field * 0.3}
          r="3.2"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.2"
        />
        <Pipette
          x={PICKER.x + 6}
          y={HUE_Y - 4}
          width={8}
          height={8}
          color="#3f3f46"
          strokeWidth={2}
        />
        <motion.circle
          cx={PICKER.x + 23}
          cy={HUE_Y}
          r="5"
          style={{ fill: penColor }}
        />
        <rect
          x={HUE_SLIDER.x}
          y={HUE_SLIDER.y}
          width={HUE_SLIDER.width}
          height={HUE_SLIDER.height}
          rx={HUE_SLIDER.height / 2}
          fill="url(#hero-picker-hues)"
        />
        <motion.circle
          cx={hueThumbX}
          cy={HUE_Y}
          r="4"
          fill="#ffffff"
          style={{ filter: "drop-shadow(0 0.5px 1px rgb(0 0 0 / 0.4))" }}
        />
        <rect
          x={PICKER.x + 6}
          y={PICKER.y + 87}
          width={86}
          height={13}
          rx="2"
          fill="#ffffff"
          stroke="#d4d4d8"
          strokeWidth="0.6"
        />
        <g fontWeight="500" textAnchor="middle">
          <motion.text
            x={PICKER.x + 49}
            y={PICKER.y + 95.6}
            fontSize="5.4"
            fill="#18181b"
          >
            {penColorHex}
          </motion.text>
          <text
            x={PICKER.x + 49}
            y={PICKER.y + 108}
            fontSize="4.2"
            fill="#71717a"
          >
            HEX
          </text>
        </g>
        <ChevronsUpDown
          x={PICKER.x + 97}
          y={PICKER.y + 89.5}
          width={8}
          height={8}
          color="#52525b"
          strokeWidth={2}
        />
      </motion.g>

      {/* The cursor, its tip at the point it acts on */}
      <motion.g
        aria-hidden
        style={{ x: cursorX, y: cursorY, opacity: cursorOpacity }}
      >
        <motion.path
          d="M0 0 L0 15 L3.8 11.4 L6.4 17 L8.6 16 L6.1 10.6 L10.8 10.6 Z"
          fill="#1a1a1a"
          stroke="#ffffff"
          strokeWidth="1.2"
          strokeLinejoin="round"
          style={{ scale: cursorScale, originX: 0, originY: 0 }}
        />
      </motion.g>
    </svg>
  );
}

// A text box's caret: a thin bar in the note's color after the last typed
// character. Solid while keys are landing, blinking while the box waits.
function Caret({
  note,
  x,
  opacity,
  className,
}: {
  note: { y: number; fontSize: number };
  x: MotionValue<number>;
  opacity: MotionValue<number>;
  className: string;
}) {
  return (
    <motion.line
      x1={x}
      x2={x}
      y1={note.y - note.fontSize * 0.82}
      y2={note.y + note.fontSize * 0.18}
      strokeWidth="1.4"
      className={className}
      style={{ opacity }}
    />
  );
}

// A note's typing, measured off its text: how wide the typed part is (for
// the mask that shows it), where its caret sits and whether the caret shows
function useTyping(
  clock: MotionValue<number>,
  textRef: RefObject<SVGTextElement | null>,
  note: "like" | "bigger"
) {
  const { x, text } = MARKUP[note];
  const typing = TYPING[note];
  const keystrokeTimes = KEYSTROKES[note];
  const getTypedWidth = (time: number) => {
    const typedCount = keystrokeTimes.filter((at) => time >= at).length;
    if (typedCount === 0 || !textRef.current) return 0;
    // The width of the characters typed so far, as the font sets them
    return textRef.current.getSubStringLength(
      0,
      Math.min(typedCount, text.length)
    );
  };
  return {
    typedWidth: useTransform(clock, (time) => {
      const width = getTypedWidth(time);
      return width > 0 ? width + 3 : 0;
    }),
    caretX: useTransform(clock, (time) => x + getTypedWidth(time) + 1),
    caretOpacity: useTransform(clock, (time): number => {
      if (time < typing.open || time >= typing.close) return 0;
      // Solid while typing, then blinking
      if (time <= typing.end + 0.1) return 1;
      return (time - typing.end) % CARET_BLINK < CARET_BLINK / 2 ? 1 : 0;
    }),
  };
}

// A value that follows a mark's drawing: its step's eased progress, mapped
// to the value
function useMarkValue(
  clock: MotionValue<number>,
  mark: Mark,
  mapProgress: (progress: number) => number
) {
  const step = stepFor(mark);
  return useTransform(clock, (time) =>
    mapProgress(getStepProgress(step, time))
  );
}

// An opacity that switches from 0 to 1 the moment a mark starts drawing
function useStartedOpacity(clock: MotionValue<number>, mark: Mark) {
  const { start } = stepFor(mark);
  return useTransform(clock, (time) => (time > start ? 1 : 0));
}
