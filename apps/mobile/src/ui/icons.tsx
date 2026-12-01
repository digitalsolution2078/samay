/** Minimal stroke icons drawn with react-native-svg (no icon font needed). */
import React from 'react';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

export type IconName =
  | 'home'
  | 'clock'
  | 'calendar'
  | 'user'
  | 'check'
  | 'alert'
  | 'location'
  | 'qr'
  | 'chevron'
  | 'cloudOff'
  | 'sync'
  | 'bell'
  | 'id'
  | 'gear'
  | 'help'
  | 'sos'
  | 'devices'
  | 'logout'
  | 'coffee';

export function Icon({ name, size = 24, color = '#000', strokeWidth = 2 }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  const p = { stroke: color, strokeWidth, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      {name === 'home' && <Path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" {...p} />}
      {name === 'clock' && (
        <>
          <Circle cx={12} cy={12} r={9} {...p} />
          <Path d="M8.5 12.5 11 15l4.5-5" {...p} />
        </>
      )}
      {name === 'calendar' && (
        <>
          <Rect x={3} y={5} width={18} height={16} rx={2} {...p} />
          <Line x1={3} y1={10} x2={21} y2={10} {...p} />
          <Line x1={8} y1={3} x2={8} y2={7} {...p} />
          <Line x1={16} y1={3} x2={16} y2={7} {...p} />
        </>
      )}
      {name === 'user' && (
        <>
          <Circle cx={12} cy={8} r={4} {...p} />
          <Path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" {...p} />
        </>
      )}
      {name === 'check' && <Path d="M5 12.5 10 17l9-10" {...p} />}
      {name === 'alert' && (
        <>
          <Path d="M12 3 2 20h20z" {...p} />
          <Line x1={12} y1={10} x2={12} y2={14} {...p} />
          <Circle cx={12} cy={17} r={0.6} {...p} />
        </>
      )}
      {name === 'location' && (
        <>
          <Path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" {...p} />
          <Circle cx={12} cy={9.5} r={2.5} {...p} />
        </>
      )}
      {name === 'qr' && (
        <>
          <Rect x={3} y={3} width={7} height={7} {...p} />
          <Rect x={14} y={3} width={7} height={7} {...p} />
          <Rect x={3} y={14} width={7} height={7} {...p} />
          <Path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" {...p} />
        </>
      )}
      {name === 'chevron' && <Path d="m9 5 7 7-7 7" {...p} />}
      {name === 'cloudOff' && (
        <>
          <Path d="M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.3 9.2 4.5 4.5 0 0 0 7 18z" {...p} />
          <Line x1={3} y1={3} x2={21} y2={21} {...p} />
        </>
      )}
      {name === 'sync' && <Path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4" {...p} />}
      {name === 'bell' && <Path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" {...p} />}
      {name === 'id' && (
        <>
          <Rect x={3} y={5} width={18} height={14} rx={2} {...p} />
          <Circle cx={9} cy={11} r={2} {...p} />
          <Path d="M6 16c.7-1.5 1.8-2 3-2s2.3.5 3 2M14 10h4M14 13h4" {...p} />
        </>
      )}
      {name === 'gear' && (
        <>
          <Circle cx={12} cy={12} r={3} {...p} />
          <Path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" {...p} />
        </>
      )}
      {name === 'help' && (
        <>
          <Circle cx={12} cy={12} r={9} {...p} />
          <Path d="M9.5 9.5a2.5 2.5 0 0 1 4.8 1c0 1.7-2.3 2-2.3 3.5M12 17h.01" {...p} />
        </>
      )}
      {name === 'sos' && (
        <>
          <Circle cx={12} cy={12} r={9} {...p} />
          <Line x1={12} y1={7} x2={12} y2={13} {...p} />
          <Circle cx={12} cy={16.5} r={0.6} {...p} />
        </>
      )}
      {name === 'devices' && (
        <>
          <Rect x={7} y={2} width={10} height={20} rx={2} {...p} />
          <Line x1={11} y1={18} x2={13} y2={18} {...p} />
        </>
      )}
      {name === 'logout' && <Path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 8l-4 4 4 4M6 12h10" {...p} />}
      {name === 'coffee' && <Path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10h2a2 2 0 0 1 0 4h-2M8 3v3M12 3v3" {...p} />}
    </Svg>
  );
}

/** The SAMAY mark (clock face whose hands form a check mark). Colours follow the provisional brand tokens. */
export function SamayMark({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024" accessibilityLabel="SAMAY">
      <Rect width={1024} height={1024} rx={224} fill="#2563CF" />
      <Circle cx={512} cy={512} r={336} fill="#FFFFFF" />
      <Circle cx={512} cy={512} r={336} fill="none" stroke="#B3CCFF" strokeWidth={20} />
      <Line x1={512} y1={214} x2={512} y2={266} stroke="#163F8A" strokeWidth={30} strokeLinecap="round" />
      <Line x1={810} y1={512} x2={758} y2={512} stroke="#163F8A" strokeWidth={30} strokeLinecap="round" />
      <Line x1={512} y1={810} x2={512} y2={758} stroke="#163F8A" strokeWidth={30} strokeLinecap="round" />
      <Line x1={214} y1={512} x2={266} y2={512} stroke="#163F8A" strokeWidth={30} strokeLinecap="round" />
      <Path d="M378 488 L480 590 L688 360" fill="none" stroke="#E08A12" strokeWidth={70} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={480} cy={590} r={22} fill="#163F8A" />
    </Svg>
  );
}
