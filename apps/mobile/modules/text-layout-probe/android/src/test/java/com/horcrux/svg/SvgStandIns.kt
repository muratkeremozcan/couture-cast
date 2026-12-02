// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
package com.horcrux.svg

import android.content.Context
import android.widget.FrameLayout
import com.facebook.react.uimanager.ReactCompoundView

/** react-native-svg's root view: a ReactCompoundView for touch targeting (SvgView.java). */
class SvgView(context: Context) : FrameLayout(context), ReactCompoundView {
  override fun reactTagForTouch(touchX: Float, touchY: Float): Int = id
}

/** A shape node, a child view of the SvgView that draws no text. */
open class GroupView(context: Context) : FrameLayout(context)

/** The <Text> node; TSpanView and TextPathView extend it. */
open class TextView(context: Context) : GroupView(context)

class TSpanView(context: Context) : TextView(context)
