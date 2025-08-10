import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { websocketService } from '../utils/websocket';
import { getChatHistory, type ChatMessage } from '../services/chatService';
import axiosInstance from '../axiosInstance';

const WHISPER_SAMPLING_RATE = 16_000;
const MAX_AUDIO_LENGTH = 30; // seconds
const MAX_SAMPLES = WHISPER_SAMPLING_RATE * MAX_AUDIO_LENGTH;

const Interview: React.FC = () => {
  const navigate = useNavigate();
  const { roomId } = useParams<{ roomId?: string }>();
  const [isCameraOn, setIsCameraOn] = useState(true);
  const [isMicOn, setIsMicOn] = useState(true);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [hasCamera, setHasCamera] = useState(true);
  const [showExitDialog, setShowExitDialog] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  // Speech recognition states
  const [status, setStatus] = useState<string | null>(null);
  const [loadingMessage, setLoadingMessage] = useState("");
  const [transcribedText, setTranscribedText] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [chunks, setChunks] = useState<Blob[]>([]);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [inputText, setInputText] = useState("");
  const [chatMessages, setChatMessages] = useState<{ text: string; isUser: boolean }[]>([
    { text: "안녕하세요. 저는 AI 면접관입니다. 면접을 시작하겠습니다.", isUser: false }
  ]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [websocketError, setWebsocketError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingStartTime, setRecordingStartTime] = useState<Date | null>(null);
  const [videoChunks, setVideoChunks] = useState<Blob[]>([]);

  // WebSocket 연결 및 메시지 처리
  useEffect(() => {
    console.log('Interview 컴포넌트 마운트 - WebSocket 연결 시작');
    
    // WebSocket 연결 상태 리셋
    websocketService.resetConnectionState();
    
    // WebSocket 에러 콜백 설정
    websocketService.setErrorCallback((error: string) => {
      setWebsocketError(error);
    });

    // 브라우저 뒤로가기/새로고침 시 WebSocket 연결 정리
    const handleBeforeUnload = () => {
      console.log('페이지 언로드 - WebSocket 연결 해제');
      websocketService.disconnect();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    // WebSocket 연결
    try {
      websocketService.connect();
      
      // WebSocket 연결 상태 확인을 위한 타이머
      const connectionCheckTimer = setTimeout(() => {
        if (!websocketService.isConnected()) {
          setWebsocketError('WebSocket 연결에 실패했습니다. 서버와의 연결을 확인해주세요.');
        }
      }, 3000); // 3초 후 연결 상태 확인
      
      return () => {
        clearTimeout(connectionCheckTimer);
      };
    } catch (error) {
      setWebsocketError('WebSocket 연결 중 오류가 발생했습니다.');
    }

    // WebSocket 메시지 핸들러 추가
    const handleWebSocketMessage = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data);
        console.log('Interview - WebSocket 메시지 수신:', data);
        
        // 면접 관련 메시지 처리
        if (data.type === 'interview_question') {
          setChatMessages(prev => [...prev, { text: data.message, isUser: false }]);
        } else if (data.type === 'interview_feedback') {
          setChatMessages(prev => [...prev, { text: data.message, isUser: false }]);
        }
      } catch (error) {
        console.error('Interview - WebSocket 메시지 파싱 오류:', error);
      }
    };

    // WebSocket 이벤트 리스너 추가
    const ws = (websocketService as any).ws;
    if (ws) {
      ws.addEventListener('message', handleWebSocketMessage);
    }

    // 컴포넌트 언마운트 시 WebSocket 연결 해제 및 이벤트 리스너 제거
    return () => {
      console.log('Interview 컴포넌트 언마운트 - WebSocket 연결 해제');
      
      // beforeunload 이벤트 리스너 제거
      window.removeEventListener('beforeunload', handleBeforeUnload);
      
      // 녹화 중지
      if (isRecording) {
        stopRecording();
      }
      
      // WebSocket 연결 해제
      websocketService.disconnect();
      
      // 이벤트 리스너 제거
      if (ws) {
        ws.removeEventListener('message', handleWebSocketMessage);
      }
    };
  }, []); // 빈 의존성 배열로 컴포넌트 마운트 시 한 번만 실행

  // roomId 변경 시 채팅방 참여 및 히스토리 로드
  useEffect(() => {
    if (roomId && websocketService.isConnected()) {
      console.log('roomId 변경 - 채팅방 참여 및 히스토리 로드:', roomId);
      
      // 채팅 히스토리 로드
      loadChatHistory(roomId);
      
      // 채팅방 참여
      setTimeout(() => {
        if (websocketService.isConnected()) {
          websocketService.send({
            type: 'join_room',
            roomId: roomId
          });
        } else {
          setWebsocketError('채팅방 연결에 실패했습니다. 다시 시도해주세요.');
        }
      }, 1000); // WebSocket 연결 후 1초 뒤에 전송
    }
  }, [roomId]); // roomId만 의존성으로 설정

  const loadChatHistory = async (roomId: string) => {
    setIsLoadingHistory(true);
    try {
      const messages = await getChatHistory(roomId);
      const formattedMessages = messages.map((msg: ChatMessage) => ({
        text: msg.content,
        isUser: msg.messageType === 'USER'
      }));
      
      if (formattedMessages.length > 0) {
        setChatMessages(formattedMessages);
      }
    } catch (error) {
      console.error('채팅방 히스토리 로드 실패:', error);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (!workerRef.current) {
      workerRef.current = new Worker(new URL('../workers/speechRecognition.worker.js', import.meta.url), {
        type: 'module',
      });
    }

    const onMessageReceived = (e: MessageEvent) => {
      switch (e.data.status) {
        case "loading":
          setStatus("loading");
          setLoadingMessage(e.data.data);
          break;
        case "ready":
          setStatus("ready");
          recorderRef.current?.start();
          break;
        case "start":
          setIsProcessing(true);
          recorderRef.current?.requestData();
          break;
        case "update":
          break;
        case "complete":
          setIsSending(prev => {
            if (prev) return prev;
            setIsProcessing(false);
            setTranscribedText(e.data.output);
            
            // Send transcribed text to WebSocket
            if (websocketService.isConnected() && e.data.output) {
              websocketService.send({
                payload: e.data.output,
                messageType: "TEXT"
              });
            }
            
            // 음성 인식용 오디오는 별도 업로드하지 않음 (비디오에 포함됨)
            // if (chunks.length > 0) {
            //   const audioBlob = new Blob(chunks, { type: 'audio/wav' });
            //   uploadRecording(audioBlob, 'audio');
            // }
            
            return prev;
          });
          break;
      }
    };

    workerRef.current.addEventListener("message", onMessageReceived);

    return () => {
      workerRef.current?.removeEventListener("message", onMessageReceived);
    };
  }, []);

  useEffect(() => {
    if (recorderRef.current) return;

    if (navigator.mediaDevices.getUserMedia) {
      // First try to get both audio and video
      navigator.mediaDevices
        .getUserMedia({ audio: true, video: true })
        .then((mediaStream) => {
          setStream(mediaStream);
          if (videoRef.current) {
            videoRef.current.srcObject = mediaStream;
          }
          setHasCamera(true);

          recorderRef.current = new MediaRecorder(mediaStream);
          audioContextRef.current = new AudioContext({
            sampleRate: WHISPER_SAMPLING_RATE,
          });

          recorderRef.current.onstart = () => {
            setChunks([]);
          };

          recorderRef.current.ondataavailable = (e) => {
            if (e.data.size > 0) {
              setChunks((prev) => [...prev, e.data]);
            } else {
              setTimeout(() => {
                recorderRef.current?.requestData();
              }, 25);
            }
          };
        })
        .catch((err) => {
          console.error("Error accessing media devices:", err);
          
          // If both audio and video fail, try audio only
          if (err.name === "NotFoundError" || err.name === "NotAllowedError") {
            navigator.mediaDevices
              .getUserMedia({ audio: true, video: false })
              .then((mediaStream) => {
                setStream(mediaStream);
                setHasCamera(false);
                setDeviceError(null);

                recorderRef.current = new MediaRecorder(mediaStream);
                audioContextRef.current = new AudioContext({
                  sampleRate: WHISPER_SAMPLING_RATE,
                });

                recorderRef.current.onstart = () => {
                  setChunks([]);
                };

                recorderRef.current.ondataavailable = (e) => {
                  if (e.data.size > 0) {
                    setChunks((prev) => [...prev, e.data]);
                  } else {
                    setTimeout(() => {
                      recorderRef.current?.requestData();
                    }, 25);
                  }
                };
              })
              .catch((audioErr) => {
                console.error("Error accessing audio:", audioErr);
                let errorMessage = "마이크에 접근할 수 없습니다.";
                
                if (audioErr.name === "NotFoundError") {
                  errorMessage = "마이크를 찾을 수 없습니다. 기기가 연결되어 있는지 확인해주세요.";
                } else if (audioErr.name === "NotAllowedError") {
                  errorMessage = "마이크 접근 권한이 거부되었습니다. 브라우저 설정에서 권한을 확인해주세요.";
                } else if (audioErr.name === "NotReadableError") {
                  errorMessage = "마이크가 다른 애플리케이션에서 사용 중입니다.";
                }
                
                setDeviceError(errorMessage);
              });
          } else {
            let errorMessage = "카메라나 마이크에 접근할 수 없습니다.";
            if (err.name === "NotReadableError") {
              errorMessage = "카메라나 마이크가 다른 애플리케이션에서 사용 중입니다.";
            }
            setDeviceError(errorMessage);
          }
        });
    } else {
      setDeviceError("이 브라우저는 카메라와 마이크를 지원하지 않습니다.");
    }

    return () => {
      recorderRef.current?.stop();
      recorderRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!recorderRef.current) return;
    if (isProcessing) return;
    if (status !== "ready") return;

    if (chunks.length > 0) {
      const blob = new Blob(chunks, { type: recorderRef.current.mimeType });
      const fileReader = new FileReader();

      fileReader.onloadend = async () => {
        const arrayBuffer = fileReader.result as ArrayBuffer;
        const decoded = await audioContextRef.current?.decodeAudioData(arrayBuffer);
        if (decoded) {
          let audio = decoded.getChannelData(0);
          if (audio.length > MAX_SAMPLES) {
            audio = audio.slice(-MAX_SAMPLES);
          }

          workerRef.current?.postMessage({
            type: "generate",
            data: { audio, language: "ko" },
          });
        }
      };
      fileReader.readAsArrayBuffer(blob);
    } else {
      recorderRef.current?.requestData();
    }
  }, [status, isProcessing, chunks]);

  // Update input text when transcription changes
  useEffect(() => {
    if (transcribedText) {
      setInputText(transcribedText);
    }
  }, [transcribedText]);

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

  const startSpeechRecognition = () => {
    if (status === null) {
      workerRef.current?.postMessage({ type: "load" });
      setStatus("loading");
      setIsSending(false);
      
      // Send message to indicate speech recognition is starting
      if (websocketService.isConnected()) {
        websocketService.send({
          messageType: "SPEECH_START"
        });
      }
    }
  };

  const handleSend = () => {
    const text = inputText?.toString() || '';
    if (text.trim()) {
      // Add the message to chat
      setChatMessages(prev => [...prev, { text, isUser: true }]);
      
      // Send message to WebSocket
      if (websocketService.isConnected()) {
        websocketService.send({
          payload: text,
          messageType: "TEXT"
        });
      }
      
      // Stop speech recognition if it's active
      if (status === "ready") {
        recorderRef.current?.stop();
        setStatus(null);
        setChunks([]); // Clear any pending chunks
        setIsProcessing(false); // Ensure processing is stopped
        
        // Use state update callback to ensure we have the latest state
        setIsSending(prev => {
          return true;
        });
      }

      // Clear all text states
      setTranscribedText("");
      setInputText("");
    }
  };

  const handleInputClick = () => {
    if (status === "ready") {
      recorderRef.current?.stop();
      setStatus(null);
      setChunks([]);
      setIsProcessing(false);
      setIsSending(false);
      
      // Send SUSPEND message to stop speech recognition
      if (websocketService.isConnected()) {
        websocketService.send({
          messageType: "SUSPEND"
        });
      }
    }
  };

  const handleExitClick = () => {
    setShowExitDialog(true);
  };

  const handleConfirmExit = () => {
    console.log('사용자가 나가기 확인 - WebSocket 연결 해제');
    websocketService.disconnect();
    navigate('/');
  };

  const handleCancelExit = () => {
    setShowExitDialog(false);
  };

  const startRecording = () => {
    if (stream && !isRecording) {
      setIsRecording(true);
      setRecordingStartTime(new Date());
      setVideoChunks([]);
      
      // 비디오 녹화 시작 (오디오 포함)
      const supportedTypes = [
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm',
        'video/mp4'
      ];
      
      let selectedType = 'video/webm';
      for (const type of supportedTypes) {
        if (MediaRecorder.isTypeSupported(type)) {
          selectedType = type;
          break;
        }
      }
      
      const videoRecorder = new MediaRecorder(stream, {
        mimeType: selectedType
      });
      
      console.log('녹화 시작 - 스트림 트랙:', stream.getTracks().map(track => track.kind));
      console.log('선택된 MIME 타입:', selectedType);
      
      videoRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          setVideoChunks(prev => [...prev, event.data]);
        }
      };
      
      videoRecorder.onstop = () => {
        console.log('비디오 녹화 완료');
        console.log('녹화된 청크 수:', videoChunks.length);
      };
      
      videoRecorder.start();
      
      // 전역 변수로 저장하여 나중에 중지할 수 있도록 함
      (window as any).videoRecorder = videoRecorder;
    }
  };

  const stopRecording = async () => {
    if (isRecording && (window as any).videoRecorder) {
      const videoRecorder = (window as any).videoRecorder;
      videoRecorder.stop();
      setIsRecording(false);
      
      // 녹화된 비디오 데이터 처리
      setTimeout(async () => {
        if (videoChunks.length > 0) {
          const videoBlob = new Blob(videoChunks, { type: 'video/webm' });
          console.log('비디오 블롭 크기:', videoBlob.size, 'bytes');
          console.log('비디오 블롭 타입:', videoBlob.type);
          await uploadRecording(videoBlob, 'video');
        } else {
          console.log('녹화된 비디오 청크가 없습니다.');
        }
      }, 1000); // 녹화 중지 후 1초 대기
    }
  };

  const uploadRecording = async (blob: Blob, type: 'video') => {
    try {
      const formData = new FormData();
      
      // 파일 확장자 결정
      let extension = 'webm';
      if (blob.type.includes('mp4')) {
        extension = 'mp4';
      }
      
      formData.append('file', blob, `video_recording_${Date.now()}.${extension}`);
      formData.append('roomId', roomId || '');
      formData.append('type', 'video');
      
      const response = await axiosInstance.post('/api/v1/chat/recording', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      
      if (response.data.success) {
        console.log('비디오 녹화 업로드 성공');
      }
    } catch (error) {
      console.error('비디오 녹화 업로드 실패:', error);
    }
  };

  const formatRecordingTime = () => {
    if (!recordingStartTime) return '00:00';
    const now = new Date();
    const diff = Math.floor((now.getTime() - recordingStartTime.getTime()) / 1000);
    const minutes = Math.floor(diff / 60);
    const seconds = diff % 60;
    return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  };

  // 녹화 시간 실시간 업데이트
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isRecording) {
      interval = setInterval(() => {
        // 강제로 리렌더링하여 시간 업데이트
        setRecordingStartTime(prev => prev);
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isRecording]);

  if (deviceError) {
    return (
      <div className="min-h-screen bg-gray-900 text-white flex items-center justify-center">
        <div className="bg-gray-800 p-8 rounded-lg max-w-md text-center">
          <h2 className="text-2xl font-bold mb-4">장치 접근 오류</h2>
          <p className="text-gray-300 mb-6">{deviceError}</p>
          <button
            onClick={() => window.location.reload()}
            className="bg-blue-500 px-6 py-2 rounded-lg hover:bg-blue-600 transition-colors"
          >
            다시 시도
          </button>
        </div>
      </div>
    );
  }

  if (websocketError) {
    return (
      <div className="min-h-screen bg-gray-900 text-white flex items-center justify-center">
        <div className="bg-gray-800 p-8 rounded-lg max-w-md text-center">
          <div className="text-red-500 mb-4">
            <svg className="w-16 h-16 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z" />
            </svg>
          </div>
          <h2 className="text-2xl font-bold mb-4">서버 연결 오류</h2>
          <p className="text-gray-300 mb-6">{websocketError}</p>
          <div className="space-y-3">
            <button
              onClick={() => {
                setWebsocketError(null);
                window.location.reload();
              }}
              className="bg-blue-500 px-6 py-2 rounded-lg hover:bg-blue-600 transition-colors mr-3"
            >
              다시 시도
            </button>
            <button
              onClick={() => navigate('/')}
              className="bg-gray-600 px-6 py-2 rounded-lg hover:bg-gray-700 transition-colors"
            >
              홈으로 돌아가기
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-900 text-white">
      <div className="container mx-auto px-4 py-8">
        <div className="flex justify-between items-center mb-4">
          <h1 className="text-2xl font-bold">AI 면접</h1>
          <div className="flex gap-4">
            {/* 녹화 버튼 */}
            <button
              onClick={isRecording ? stopRecording : startRecording}
              className={`p-2 rounded-full transition-colors ${
                isRecording ? 'bg-red-500 hover:bg-red-600' : 'bg-green-500 hover:bg-green-600'
              }`}
              title={isRecording ? '녹화 중지' : '녹화 시작'}
            >
              <div className="flex items-center space-x-2">
                <svg 
                  xmlns="http://www.w3.org/2000/svg" 
                  className="h-5 w-5 text-white" 
                  fill="none" 
                  viewBox="0 0 24 24" 
                  stroke="currentColor"
                >
                  {isRecording ? (
                    <path 
                      strokeLinecap="round" 
                      strokeLinejoin="round" 
                      strokeWidth={2} 
                      d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z M9 10a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4z" 
                    />
                  ) : (
                    <path 
                      strokeLinecap="round" 
                      strokeLinejoin="round" 
                      strokeWidth={2} 
                      d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" 
                    />
                  )}
                </svg>
                {isRecording && (
                  <span className="text-white text-sm font-medium">
                    {formatRecordingTime()}
                  </span>
                )}
              </div>
            </button>
            {hasCamera && (
              <button
                onClick={toggleCamera}
                className={`p-2 rounded-full ${isCameraOn ? 'bg-blue-500' : 'bg-red-500'}`}
                title={isCameraOn ? '카메라 끄기' : '카메라 켜기'}
              >
                <svg 
                  xmlns="http://www.w3.org/2000/svg" 
                  className="h-5 w-5 text-white" 
                  fill="none" 
                  viewBox="0 0 24 24" 
                  stroke="currentColor"
                >
                  <path 
                    strokeLinecap="round" 
                    strokeLinejoin="round" 
                    strokeWidth={2} 
                    d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" 
                  />
                </svg>
              </button>
            )}
            <button
              onClick={handleExitClick}
              className="p-2 rounded-full bg-red-500 hover:bg-red-600 transition-colors"
              title="나가기"
            >
              <svg 
                xmlns="http://www.w3.org/2000/svg" 
                className="h-5 w-5 text-white" 
                fill="none" 
                viewBox="0 0 24 24" 
                stroke="currentColor"
              >
                <path 
                  strokeLinecap="round" 
                  strokeLinejoin="round" 
                  strokeWidth={2} 
                  d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" 
                />
              </svg>
            </button>
          </div>
        </div>

        {/* 메인 레이아웃 - 세로 배치 */}
        <div className="space-y-4 h-[calc(100vh-200px)] overflow-hidden">
          {/* 상단: 사용자 비디오 */}
          <div className="relative w-96 h-64 bg-gray-800 rounded-lg overflow-hidden mx-auto">
            {hasCamera ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-2xl font-bold text-gray-600">카메라 없음</div>
              </div>
            )}
            {/* 마이크 버튼 */}
            <button
              onClick={toggleMic}
              className={`absolute bottom-4 right-4 p-3 rounded-full transition-colors ${
                isMicOn ? 'bg-blue-500 hover:bg-blue-600' : 'bg-red-500 hover:bg-red-600'
              }`}
              title={isMicOn ? '마이크 끄기' : '마이크 켜기'}
            >
              <svg 
                xmlns="http://www.w3.org/2000/svg" 
                className="h-6 w-6 text-white" 
                fill="none" 
                viewBox="0 0 24 24" 
                stroke="currentColor"
              >
                {isMicOn ? (
                  <path 
                    strokeLinecap="round" 
                    strokeLinejoin="round" 
                    strokeWidth={2} 
                    d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" 
                  />
                ) : (
                  <path 
                    strokeLinecap="round" 
                    strokeLinejoin="round" 
                    strokeWidth={2} 
                    d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" 
                  />
                )}
              </svg>
            </button>
          </div>

          {/* 중간: 채팅 영역 */}
          <div className="bg-gray-800 rounded-lg p-4 h-48 overflow-y-auto flex-1">
            <div className="space-y-4">
              {isLoadingHistory ? (
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-500"></div>
                  <span className="ml-3 text-gray-400">채팅 기록을 불러오는 중...</span>
                </div>
              ) : (
                chatMessages.map((message, index) => (
                  <div key={index} className={`flex ${message.isUser ? 'justify-end' : 'justify-start'}`}>
                    <div className={`rounded-lg p-3 max-w-[70%] ${message.isUser ? 'bg-gray-700' : 'bg-blue-500'}`}>
                      {message.text}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* 하단: AI 면접관 패널 */}
          <div className="grid grid-cols-3 gap-4 h-32">
            {/* AI 면접관 1 */}
            <div className="relative bg-gray-800 rounded-lg overflow-hidden">
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-center">
                  <div className="text-lg font-bold text-gray-600 mb-1">AI 면접관 1</div>
                  <div className="text-xs text-gray-500">기술 면접관</div>
                </div>
              </div>
            </div>

            {/* AI 면접관 2 */}
            <div className="relative bg-gray-800 rounded-lg overflow-hidden">
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-center">
                  <div className="text-lg font-bold text-gray-600 mb-1">AI 면접관 2</div>
                  <div className="text-xs text-gray-500">인성 면접관</div>
                </div>
              </div>
            </div>

            {/* AI 면접관 3 */}
            <div className="relative bg-gray-800 rounded-lg overflow-hidden">
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-center">
                  <div className="text-lg font-bold text-gray-600 mb-1">AI 면접관 3</div>
                  <div className="text-xs text-gray-500">경력 면접관</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 입력 영역 */}
        <div className="mt-4 flex gap-4">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onClick={handleInputClick}
            placeholder="답변을 입력하세요..."
            className="flex-1 bg-gray-800 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button 
            onClick={startSpeechRecognition}
            className={`p-2 rounded-lg ${status === null ? 'bg-blue-500 hover:bg-blue-600' : 'bg-gray-700'} transition-colors`}
            title={status === null ? "음성 인식 시작" : "음성 인식 중..."}
          >
            <svg 
              xmlns="http://www.w3.org/2000/svg" 
              className="h-6 w-6" 
              fill="none" 
              viewBox="0 0 24 24" 
              stroke="currentColor"
            >
              <path 
                strokeLinecap="round" 
                strokeLinejoin="round" 
                strokeWidth={2} 
                d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" 
              />
            </svg>
          </button>
          <button 
            onClick={handleSend}
            className="bg-blue-500 px-6 py-2 rounded-lg hover:bg-blue-600 transition-colors"
          >
            전송
          </button>
        </div>

        {/* 로딩 상태 표시 */}
        {status === "loading" && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center">
            <div className="bg-gray-800 p-4 rounded-lg">
              <p className="text-white">{loadingMessage}</p>
            </div>
          </div>
        )}

        {/* 나가기 확인 다이얼로그 */}
        {showExitDialog && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-gray-800 p-6 rounded-lg max-w-md w-full mx-4">
              <h3 className="text-xl font-bold text-white mb-4">면접 종료</h3>
              <p className="text-gray-300 mb-6">정말로 면접을 종료하시겠습니까?</p>
              <div className="flex gap-4 justify-end">
                <button
                  onClick={handleCancelExit}
                  className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors"
                >
                  취소
                </button>
                <button
                  onClick={handleConfirmExit}
                  className="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors"
                >
                  종료
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Interview; 