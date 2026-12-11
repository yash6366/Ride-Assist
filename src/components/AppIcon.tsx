import React from 'react';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';

export type IconName =
  | 'home'
  | 'power'
  | 'filter'
  | 'layers'
  | 'activity'
  | 'chart'
  | 'crown'
  | 'user'
  | 'settings'
  | 'shield'
  | 'bell'
  | 'check'
  | 'check-circle'
  | 'alert'
  | 'chevron-right'
  | 'arrow-left'
  | 'external-link'
  | 'help'
  | 'file-text'
  | 'credit-card'
  | 'clock'
  | 'sparkles'
  | 'smartphone'
  | 'logout'
  | 'trash'
  | 'map-pin'
  | 'search'
  | 'swap'
  | 'car'
  | 'plus'
  | 'edit'
  | 'navigation'
  | 'x';

export const AppIcon: React.FC<{
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}> = ({ name, size = 20, color = '#0B1A33', strokeWidth = 2 }) => {
  const p = {
    stroke: color,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'home' && <Path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" {...p} />}
      {name === 'power' && (
        <>
          <Path d="M18.36 6.64a9 9 0 1 1-12.73 0" {...p} />
          <Line x1="12" y1="2" x2="12" y2="12" {...p} />
        </>
      )}
      {name === 'filter' && <Path d="M3 5h18l-7 8v6l-4-2v-4L3 5z" {...p} />}
      {name === 'layers' && (
        <>
          <Path d="M12 2L2 7l10 5 10-5-10-5z" {...p} />
          <Path d="M2 12l10 5 10-5" {...p} />
          <Path d="M2 17l10 5 10-5" {...p} />
        </>
      )}
      {name === 'activity' && <Polyline points="22 12 18 12 15 21 9 3 6 12 2 12" {...p} />}
      {name === 'chart' && (
        <>
          <Line x1="18" y1="20" x2="18" y2="10" {...p} />
          <Line x1="12" y1="20" x2="12" y2="4" {...p} />
          <Line x1="6" y1="20" x2="6" y2="14" {...p} />
        </>
      )}
      {name === 'crown' && <Path d="M3 18h18l-2-11-4.5 4.5L12 5 9.5 11.5 5 7 3 18z" {...p} />}
      {name === 'user' && (
        <>
          <Path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" {...p} />
          <Circle cx="12" cy="7" r="4" {...p} />
        </>
      )}
      {name === 'settings' && (
        <>
          <Circle cx="12" cy="12" r="3" {...p} />
          <Path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.2.64.82 1.07 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" {...p} />
        </>
      )}
      {name === 'shield' && <Path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" {...p} />}
      {name === 'bell' && (
        <>
          <Path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" {...p} />
          <Path d="M13.73 21a2 2 0 0 1-3.46 0" {...p} />
        </>
      )}
      {name === 'check' && <Polyline points="20 6 9 17 4 12" {...p} />}
      {name === 'check-circle' && (
        <>
          <Circle cx="12" cy="12" r="10" {...p} />
          <Polyline points="9 12 11.5 14.5 16 9.5" {...p} />
        </>
      )}
      {name === 'alert' && (
        <>
          <Circle cx="12" cy="12" r="10" {...p} />
          <Line x1="12" y1="8" x2="12" y2="12" {...p} />
          <Line x1="12" y1="16" x2="12.01" y2="16" {...p} />
        </>
      )}
      {name === 'chevron-right' && <Polyline points="9 18 15 12 9 6" {...p} />}
      {name === 'arrow-left' && (
        <>
          <Line x1="19" y1="12" x2="5" y2="12" {...p} />
          <Polyline points="12 19 5 12 12 5" {...p} />
        </>
      )}
      {name === 'external-link' && (
        <>
          <Path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" {...p} />
          <Polyline points="15 3 21 3 21 9" {...p} />
          <Line x1="10" y1="14" x2="21" y2="3" {...p} />
        </>
      )}
      {name === 'help' && (
        <>
          <Circle cx="12" cy="12" r="10" {...p} />
          <Path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" {...p} />
          <Line x1="12" y1="17" x2="12.01" y2="17" {...p} />
        </>
      )}
      {name === 'file-text' && (
        <>
          <Path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" {...p} />
          <Polyline points="14 2 14 8 20 8" {...p} />
          <Line x1="16" y1="13" x2="8" y2="13" {...p} />
          <Line x1="16" y1="17" x2="8" y2="17" {...p} />
        </>
      )}
      {name === 'credit-card' && (
        <>
          <Rect x="2" y="5" width="20" height="14" rx="2" {...p} />
          <Line x1="2" y1="10" x2="22" y2="10" {...p} />
        </>
      )}
      {name === 'clock' && (
        <>
          <Circle cx="12" cy="12" r="10" {...p} />
          <Polyline points="12 6 12 12 16 14" {...p} />
        </>
      )}
      {name === 'sparkles' && <Path d="M12 3l1.8 4.8L18.5 9.5l-4.7 1.7L12 16l-1.8-4.8-4.7-1.7 4.7-1.7L12 3z" {...p} />}
      {name === 'smartphone' && (
        <>
          <Rect x="5" y="2" width="14" height="20" rx="2" {...p} />
          <Line x1="12" y1="18" x2="12.01" y2="18" {...p} />
        </>
      )}
      {name === 'logout' && (
        <>
          <Path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" {...p} />
          <Polyline points="16 17 21 12 16 7" {...p} />
          <Line x1="21" y1="12" x2="9" y2="12" {...p} />
        </>
      )}
      {name === 'trash' && (
        <>
          <Polyline points="3 6 5 6 21 6" {...p} />
          <Path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" {...p} />
          <Path d="M10 11v6" {...p} />
          <Path d="M14 11v6" {...p} />
        </>
      )}
      {name === 'map-pin' && (
        <>
          <Path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" {...p} />
          <Circle cx="12" cy="10" r="3" {...p} />
        </>
      )}
      {name === 'search' && (
        <>
          <Circle cx="11" cy="11" r="8" {...p} />
          <Line x1="21" y1="21" x2="16.65" y2="16.65" {...p} />
        </>
      )}
      {name === 'swap' && (
        <>
          <Polyline points="17 2 21 6 17 10" {...p} />
          <Line x1="3" y1="6" x2="21" y2="6" {...p} />
          <Polyline points="7 22 3 18 7 14" {...p} />
          <Line x1="21" y1="18" x2="3" y2="18" {...p} />
        </>
      )}
      {name === 'car' && (
        <>
          <Path d="M5 17h14v-5l-2-5H7l-2 5v5z" {...p} />
          <Circle cx="7.5" cy="17" r="1.5" {...p} />
          <Circle cx="16.5" cy="17" r="1.5" {...p} />
        </>
      )}
      {name === 'plus' && (
        <>
          <Line x1="12" y1="5" x2="12" y2="19" {...p} />
          <Line x1="5" y1="12" x2="19" y2="12" {...p} />
        </>
      )}
      {name === 'edit' && (
        <>
          <Path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" {...p} />
          <Path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" {...p} />
        </>
      )}
      {name === 'navigation' && <Path d="M3 11l19-9-9 19-2-8-8-2z" {...p} />}
      {name === 'x' && (
        <>
          <Line x1="18" y1="6" x2="6" y2="18" {...p} />
          <Line x1="6" y1="6" x2="18" y2="18" {...p} />
        </>
      )}
    </Svg>
  );
};
