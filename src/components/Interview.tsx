import React, { useEffect, useRef, useState } from 'react';

const Interview: React.FC = () => {
  const [isCameraOn, setIsCameraOn] = useState(true);
  const [isMicOn, setIsMicOn] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch (err) {
        console.error('Error accessing camera:', err);
      }
    };

    startCamera();

    return () => {
      if (videoRef.current?.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  const toggleCamera = () => {
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      const videoTrack = stream.getVideoTracks()[0];
      videoTrack.enabled = !videoTrack.enabled;
      setIsCameraOn(!isCameraOn);
    }
  };

  const toggleMic = () => {
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      const audioTrack = stream.getAudioTracks()[0];
      audioTrack.enabled = !audioTrack.enabled;
      setIsMicOn(!isMicOn);
    }
  };

  return (
    <div className="min-h-screen bg-gray-900 text-white">
      <div className="container mx-auto px-4 py-8">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-2xl font-bold">AI 면접</h1>
          <div className="flex gap-4">
            <button
              onClick={toggleCamera}
              className={`p-3 rounded-full ${isCameraOn ? 'bg-blue-500' : 'bg-red-500'}`}
            >
              {isCameraOn ? '카메라 끄기' : '카메라 켜기'}
            </button>
            <button
              onClick={toggleMic}
              className={`p-3 rounded-full ${isMicOn ? 'bg-blue-500' : 'bg-red-500'}`}
            >
              {isMicOn ? '마이크 끄기' : '마이크 켜기'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-8">
          {/* 사용자 비디오 */}
          <div className="relative aspect-video bg-gray-800 rounded-lg overflow-hidden">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
          </div>

          {/* AI 면접관 비디오 */}
          <div className="relative aspect-video bg-gray-800 rounded-lg overflow-hidden">
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="text-4xl font-bold text-gray-600">AI 면접관</div>
            </div>
          </div>
        </div>

        {/* 채팅 영역 */}
        <div className="mt-8 bg-gray-800 rounded-lg p-4 h-64 overflow-y-auto">
          <div className="space-y-4">
            <div className="flex justify-start">
              <div className="bg-blue-500 rounded-lg p-3 max-w-[70%]">
                안녕하세요. 저는 AI 면접관입니다. 면접을 시작하겠습니다.
              </div>
            </div>
          </div>
        </div>

        {/* 입력 영역 */}
        <div className="mt-4 flex gap-4">
          <input
            type="text"
            placeholder="답변을 입력하세요..."
            className="flex-1 bg-gray-800 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button className="bg-blue-500 px-6 py-2 rounded-lg hover:bg-blue-600 transition-colors">
            전송
          </button>
        </div>
      </div>
    </div>
  );
};

export default Interview; 