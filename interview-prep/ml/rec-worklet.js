// Microphone tap for spoken answers: passes raw mono frames to the page (stays in the browser).
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('k101-tap', Tap);
