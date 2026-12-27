// When each word of public/sample-lecture.mp3 is said, in seconds. The voice is
// a computer one (Kokoro-82M, Apache 2.0, voice bf_emma), made on 2026-12-27;
// the times come from a speech recogniser run on the finished lines. Change a
// line in SampleLecture.tsx and both have to be made again.

export const SPEECH_SRC = '/sample-lecture.mp3'
export const SPEECH_END = 25.96
export const LINE_START = [0.3, 5.38, 10.87, 16.04, 21.42]
export const LINE_END = [4.93, 10.42, 15.59, 20.97, 25.36]
/** One time for every word of the English lines. */
export const WORD_AT = [
  [0.3, 0.54, 0.74, 0.82, 1.04, 1.26, 1.44, 1.66, 2.48, 2.72, 3.06, 3.24, 3.4, 3.72],
  [5.38, 5.44, 5.76, 6.28, 6.68, 7.18, 7.32, 7.52, 7.82, 8.72, 8.84, 8.94, 9.2, 9.42, 9.68],
  [10.87, 10.93, 11.47, 11.77, 11.99, 12.27, 13.11, 13.25, 13.37, 13.51, 13.63, 13.79, 14.03, 14.25, 14.35, 14.59, 14.77, 14.99, 15.09, 15.21],
  [16.04, 16.12, 16.2, 16.3, 16.52, 16.94, 17.52, 17.74, 18.24, 19.48, 19.58, 20.1],
  [21.42, 21.64, 21.8, 22, 22.32, 22.52, 22.62, 22.74, 23.02, 23.17, 24.1, 24.14, 24.22, 24.38, 24.7],
]
/** How loud it is, 0 to 9, ten times a second: the bars under the words. */
export const LEVELS = '00058867775665474466542000578666454556654565433652000368757667446356764645576565545300006686568674545642100043989546662575457643000376657457646563556565555300007766681655758565467446855554655300077597444552654300008835756764576656734566620027477455564543000000'
