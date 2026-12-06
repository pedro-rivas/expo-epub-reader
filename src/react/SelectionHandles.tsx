/**
 * The two draggable selection handles (start: knob above the caret, end: knob below).
 * Coordinates are those of the view the handles are placed in; drags report the point
 * under the caret's middle, moved with the finger.
 */
import React from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';

import type { CaretRect } from './engine';

export type HandleSide = 'start' | 'end';

interface Props {
  start?: CaretRect;
  end?: CaretRect;
  color: string;
  onDrag: (side: HandleSide, x: number, y: number) => void;
  onDragEnd?: () => void;
}

const KNOB = 14;
const TOUCH = 44;

type HandleProps = { side: HandleSide; caret: CaretRect } & Omit<Props, 'start' | 'end'>;

/** One handle. A class so the gesture handlers always see the latest props. */
class Handle extends React.Component<HandleProps> {
  private origin = { x: 0, y: 0 };

  private responder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    // keep the drag even if a scroll view or the pager wants it
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: () => {
      const c = this.props.caret;
      this.origin = { x: c.x, y: c.y + c.height / 2 };
    },
    onPanResponderMove: (_e, g) => this.props.onDrag(this.props.side, this.origin.x + g.dx, this.origin.y + g.dy),
    onPanResponderRelease: () => this.props.onDragEnd?.(),
    onPanResponderTerminate: () => this.props.onDragEnd?.(),
  });

  override render() {
    const { side, caret, color } = this.props;
    const top = side === 'start' ? TOUCH / 2 : 0;
    return (
      <View
        {...this.responder.panHandlers}
        hitSlop={8}
        style={[
          styles.touch,
          { left: caret.x - TOUCH / 2, top: side === 'start' ? caret.y - TOUCH / 2 : caret.y, height: caret.height + TOUCH / 2 },
        ]}
      >
        <View style={[styles.bar, { left: TOUCH / 2 - 1, top, height: caret.height, backgroundColor: color }]} />
        <View
          style={[
            styles.knob,
            { left: TOUCH / 2 - KNOB / 2, top: top + (side === 'start' ? -KNOB + 1 : caret.height - 1), backgroundColor: color },
          ]}
        />
      </View>
    );
  }
}

export function SelectionHandles({ start, end, color, onDrag, onDragEnd }: Props) {
  return (
    <>
      {start ? <Handle side="start" caret={start} color={color} onDrag={onDrag} onDragEnd={onDragEnd} /> : null}
      {end ? <Handle side="end" caret={end} color={color} onDrag={onDrag} onDragEnd={onDragEnd} /> : null}
    </>
  );
}

/** An opaque version of a (possibly translucent) CSS colour, for the handles. */
export function solidColor(color: string): string {
  const m = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*[\d.]+\s*\)$/i.exec(color);
  return m ? `rgb(${m[1]}, ${m[2]}, ${m[3]})` : color;
}

const styles = StyleSheet.create({
  touch: { position: 'absolute', width: TOUCH },
  bar: { position: 'absolute', width: 2, borderRadius: 1 },
  knob: { position: 'absolute', width: KNOB, height: KNOB, borderRadius: KNOB / 2 },
});
