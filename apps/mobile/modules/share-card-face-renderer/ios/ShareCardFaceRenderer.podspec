Pod::Spec.new do |s|
  s.name = 'ShareCardFaceRenderer'
  s.version = '1.0.0'
  s.summary = 'Renders opaque covers in a Community Share card.'
  s.license = 'UNLICENSED'
  s.author = 'CoutureCast'
  s.homepage = 'https://couturecast.app'
  s.platforms = { :ios => '15.1' }
  s.swift_version = '5.9'
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreGraphics', 'ImageIO', 'Vision'
  s.source_files = '*.swift'
end
