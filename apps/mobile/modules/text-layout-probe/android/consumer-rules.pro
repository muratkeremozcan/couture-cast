# The probe finds React Native's text views by class name and reads a few members by reflection
# (TextLayoutSnapshot.kt). A minified Release build renames them, and the probe then answers
# react_native_text_classes_missing. The module links only into COUTURE_TEXT_LAYOUT_PROBE=1
# builds, so no production build carries these rules.
-keep class com.facebook.react.views.text.ReactTextView { public *; }
-keep class com.facebook.react.views.text.PreparedLayoutTextView { public *; }
-keep class com.facebook.react.views.text.PreparedLayout { *; }
-keep class com.facebook.react.views.textinput.ReactEditText { public *; }
-keep class com.facebook.react.views.switchview.ReactSwitch { public *; }
-keep interface com.facebook.react.uimanager.ReactOverflowView { *; }
-keep interface com.facebook.react.uimanager.ReactCompoundView { *; }
-keep class com.facebook.react.R$id { public static int react_test_id; }
-keepclassmembers class com.facebook.react.views.scroll.** { public boolean getScrollEnabled(); }
