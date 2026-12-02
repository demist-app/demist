// Turns quiet lectures up before the recogniser hears them: the iPhone
// version of desktop/native/auto-gain.js.
//
// WHY (2026-12-02). A student halfway up a lecture hall got about a quarter
// of the lecture (227 words in 6 minutes on iOS 18). Nothing between the
// microphone and the recogniser raised quiet, distant speech. On the desktop
// the same fix took quiet lectures from 0% to 88% of words, though there a
// level gate was the cause; here it is unmeasured, which is why recordings now
// report their level and a hidden switch can turn this off for a side by side
// test.
//
// Same rules as the desktop:
// - Speech level is the loud end (95th percentile) of the last ~6 s of 30 ms
//   frames; noise level is the quiet end (10th percentile).
// - Gain only while speech stands at least 12 dB above the noise, so a quiet
//   room or plain hiss is never boosted.
// - Rises over about a second, drops at once if a loud sound would clip.
//
// A copy of this file is added to expo-speech-recognition by
// patches/expo-speech-recognition+56.0.4.patch (the older engine); keep the
// two the same.
import AVFoundation

final class DemistAutoGain {
  static let target: Float = 0.05
  static let maxGain: Float = 8
  static let minSnr: Float = 4
  static let rise: Float = 1.06
  static let ceiling: Float = 0.95
  private static let historyFrames = 200

  private var history = [Float](repeating: 0, count: DemistAutoGain.historyFrames)
  private var count = 0
  private(set) var gain: Float = 1
  // For the recording's report: the average gain while speech was present.
  private var gainSum: Double = 0
  private var gainFrames = 0
  private let lock = NSLock()

  var averageGain: Double {
    lock.lock(); defer { lock.unlock() }
    return gainFrames > 0 ? gainSum / Double(gainFrames) : 1
  }

  private func desiredGain() -> Float {
    let n = min(count, Self.historyFrames)
    if n < 30 { return 1 }
    let sorted = history[0..<n].sorted()
    let noise = sorted[Int(Float(n) * 0.1)]
    let speech = sorted[min(n - 1, Int(Float(n) * 0.95))]
    if speech <= 0 || speech >= Self.target { return 1 }
    if speech < max(noise, 1e-5) * Self.minSnr { return 1 }
    return min(Self.maxGain, Self.target / speech)
  }

  /// Applies gain to the buffer in place (every channel alike).
  func process(_ buffer: AVAudioPCMBuffer) {
    guard let channels = buffer.floatChannelData, buffer.frameLength > 0 else { return }
    let channelCount = Int(buffer.format.channelCount)
    let total = Int(buffer.frameLength)
    let frame = max(64, Int(buffer.format.sampleRate * 0.03))
    lock.lock(); defer { lock.unlock() }
    var start = 0
    while start < total {
      let end = min(start + frame, total)
      var sum: Float = 0, peak: Float = 0
      let first = channels[0]
      for i in start..<end {
        let v = first[i]
        sum += v * v
        let a = abs(v)
        if a > peak { peak = a }
      }
      history[count % Self.historyFrames] = sqrt(sum / Float(end - start))
      count += 1
      let want = desiredGain()
      gain = want > gain ? min(want, gain * Self.rise) : want
      // Never clip: a door slam or a cough brings it straight down.
      if peak * gain > Self.ceiling { gain = max(1, Self.ceiling / max(peak, 1e-9)) }
      if want > 1 { gainSum += Double(gain); gainFrames += 1 }
      if gain != 1 {
        for c in 0..<channelCount {
          let data = channels[c]
          for i in start..<end { data[i] *= gain }
        }
      }
      start = end
    }
  }
}
