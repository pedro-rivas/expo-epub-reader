/**
 * Screen-reader support. Pages are drawn on a Skia canvas, which VoiceOver and TalkBack
 * can't read; while a screen reader is on, the views place invisible accessible elements
 * over the text (one per paragraph, heading, image and link), with page-turn actions.
 */
import React, { forwardRef, useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';

import type { AccessibilityItem } from '../layout/typesetter';

/** Whether VoiceOver / TalkBack is running (updates live). */
function useScreenReader(): boolean {
  return useAccessibilitySetting('screenReaderChanged', readScreenReader);
}

/** Whether to render the screen-reader layer for a mode ('auto': only with a screen reader). */
export function useAccessibilityLayer(mode: 'auto' | 'always' | 'off'): boolean {
  const screenReader = useScreenReader();
  return mode === 'always' || (mode === 'auto' && screenReader);
}
const readScreenReader = () => AccessibilityInfo.isScreenReaderEnabled();
const readReduceMotion = () => AccessibilityInfo.isReduceMotionEnabled();

/** Whether the system "reduce motion" setting is on (updates live). */
export function useReduceMotion(): boolean {
  return useAccessibilitySetting('reduceMotionChanged', readReduceMotion);
}

function useAccessibilitySetting(event: 'screenReaderChanged' | 'reduceMotionChanged', read: () => Promise<boolean>): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    read()
      .then((v) => alive && setOn(v))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener(event, (v: boolean) => setOn(v));
    return () => {
      alive = false;
      sub.remove();
    };
  }, [event, read]);
  return on;
}

interface AccessibilityHandlers {
  /** A link or note reference was activated. */
  onLink: (href: string, note?: { label?: string }) => void;
  /** A paragraph was activated (double tap): show the app's controls. */
  onPress: () => void;
  /** Page turns, from the custom actions on every element. */
  onNext: () => void;
  onPrev: () => void;
}

const PAGE_ACTIONS = [
  { name: 'nextPage', label: 'Next page' },
  { name: 'previousPage', label: 'Previous page' },
  { name: 'activate' },
  { name: 'magicTap' },
];

/** A native view (the first element of an accessibility layer). */
export type ViewRef = React.ComponentRef<typeof View>;

type LayerProps = { items: AccessibilityItem[] } & AccessibilityHandlers;

/**
 * Invisible accessible elements for one page or tile. `firstRef` gets the first element,
 * so a view can move the screen reader's focus to a new page after a turn.
 */
export const AccessibilityLayer: React.ForwardRefExoticComponent<LayerProps & React.RefAttributes<ViewRef>> = forwardRef<ViewRef, LayerProps>(function AccessibilityLayer(
  { items, onLink, onPress, onNext, onPrev },
  firstRef,
) {
  return (
    <>
      {items.map((item, i) => {
        const link = item.kind === 'link' && item.href;
        const onAction = (e: AccessibilityActionEvent) => {
          switch (e.nativeEvent.actionName) {
            case 'nextPage':
              onNext();
              break;
            case 'previousPage':
              onPrev();
              break;
            case 'magicTap':
              onPress();
              break;
            case 'activate':
              if (link) onLink(item.href!, item.noteref ? { label: item.text } : undefined);
              else onPress();
              break;
          }
        };
        return (
          <View
            key={i}
            ref={i === 0 ? firstRef : undefined}
            accessible
            accessibilityRole={item.kind === 'heading' ? 'header' : item.kind === 'image' ? 'image' : item.kind === 'link' ? 'link' : 'text'}
            accessibilityLabel={item.noteref ? `Note ${item.text}` : item.text}
            accessibilityHint={item.noteref ? 'Shows the note' : undefined}
            accessibilityActions={PAGE_ACTIONS}
            onAccessibilityAction={onAction}
            // touches go to the page underneath (screen readers use the element's frame)
            pointerEvents="none"
            style={[styles.item, { left: item.x, top: item.y, width: Math.max(1, item.width), height: Math.max(1, item.height) }]}
          />
        );
      })}
    </>
  );
});

const styles = StyleSheet.create({
  item: { position: 'absolute' },
});
