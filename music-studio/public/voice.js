// One voice call with a BuddyOS assistant, over WebRTC.
// on.status(text), on.said("you" | "assistant", text, isNewLine), on.end(message?)
export async function startCall(getUrl, on) {
  let mic, pc, ws, dc, over = false, answered = false, speaker = "";
  const early = []; // the server's candidates that arrive before its answer
  const end = (message) => {
    if (over) return;
    over = true;
    if (dc?.readyState === "open") dc.send(JSON.stringify({ type: "close" }));
    ws?.close();
    pc?.close();
    mic?.getTracks().forEach((t) => t.stop());
    on.end(message);
  };

  on.status("Allow the microphone to start…");
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  } catch {
    end("We couldn't use your microphone. Allow it in your browser and try again.");
    return () => {};
  }
  on.status("Connecting…");
  let url;
  try {
    url = await getUrl(); // after the microphone: the address works once, for about a minute
  } catch (e) {
    end(e.message);
    return () => {};
  }

  pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  dc = pc.createDataChannel("data"); // before the offer, like the microphone, so both are in it
  mic.getTracks().forEach((t) => pc.addTrack(t, mic));
  const audio = new Audio();
  pc.ontrack = (e) => {
    audio.srcObject = e.streams[0];
    audio.play().catch(() => {});
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") on.status("Connected. Say hello!");
    if (pc.connectionState === "failed") end("The call dropped. Please try again.");
    if (pc.connectionState === "closed") end();
  };
  dc.onclose = () => end();
  dc.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "transcript" && m.is_final && m.text) {
      speaker = "you";
      on.said("you", m.text, true);
    } else if (m.type === "assistant_text" && m.token) {
      on.said("assistant", m.token, speaker !== "assistant");
      speaker = "assistant";
    } else if (m.type === "status" && m.status === "listening") on.status("Listening…");
    else if (m.type === "status" && m.status === "speaking_started") on.status("The assistant is speaking…");
  };

  ws = new WebSocket(url);
  pc.onicecandidate = (e) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ice-candidate", candidate: e.candidate?.toJSON() ?? null }));
  };
  ws.onopen = async () => {
    await pc.setLocalDescription(await pc.createOffer());
    ws.send(JSON.stringify({ type: "offer", sdp: { type: "offer", sdp: pc.localDescription.sdp } }));
  };
  ws.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "answer") {
      await pc.setRemoteDescription({ type: "answer", sdp: m.sdp.sdp });
      answered = true;
      for (const c of early.splice(0)) await pc.addIceCandidate(c);
    } else if (m.type === "ice-candidate" && m.candidate) {
      if (answered) await pc.addIceCandidate(m.candidate);
      else early.push(m.candidate);
    } else if (m.type === "error") end("The assistant couldn't take the call. Please try again.");
  };
  // The server closes this socket once the call is set up; the call itself goes on.
  ws.onclose = () => {
    if (!answered) end("We couldn't reach the assistant. Please try again.");
  };
  return () => end();
}
