import { useRef, useState, type ComponentProps, type ComponentRef } from 'react'
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native'

/**
 * A full-height form that stays reachable while the software keyboard is open. The app draws to the
 * edges, so the system does not resize it for the keyboard. This view ends above the keyboard, its
 * content scrolls, and a button answers the first tap.
 */
export function KeyboardScroll(props: ComponentProps<typeof ScrollView>) {
  const frame = useRef<ComponentRef<typeof View>>(null)
  // KeyboardAvoidingView compares its place in its parent with the keyboard's place in the window.
  const [top, setTop] = useState(0)
  return (
    <View
      ref={frame}
      style={styles.fill}
      onLayout={() => frame.current?.measureInWindow((_x, y) => setTop(y))}
    >
      <KeyboardAvoidingView
        style={styles.fill}
        behavior="padding"
        keyboardVerticalOffset={top}
      >
        <ScrollView keyboardShouldPersistTaps="handled" {...props} />
      </KeyboardAvoidingView>
    </View>
  )
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
