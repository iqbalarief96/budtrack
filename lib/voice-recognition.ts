interface VoiceRecognitionResult {
  success: boolean;
  transaction?: {
    type: 'INCOME' | 'EXPENSE';
    amount: number;
    description: string;
    categoryId?: string;
    walletId?: string;
    date?: string;
  };
  error?: string;
}

export async function processVoiceTransaction(audioBlob: Blob, userSettings: { language: string }): Promise<VoiceRecognitionResult> {
  try {
    // Convert audio to text using browser's Speech Recognition API
    const transcription = await convertSpeechToText(audioBlob, userSettings.language);
    
    if (!transcription) {
      return {
        success: false,
        error: 'Tidak dapat mengenali suara. Silakan coba lagi.'
      };
    }
    
    const body = new FormData()
    body.set('transcription', transcription)
    const response = await fetch('/api/voice-transcribe', { method: 'POST', body })
    return await response.json()
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Terjadi kesalahan saat memproses suara'
    };
  }
}

/**
 * Converts speech audio to text using the Web Speech API
 */
async function convertSpeechToText(audioBlob: Blob, language: string = 'id-ID'): Promise<string> {
  return new Promise((resolve, reject) => {
    // Check if Speech Recognition API is available
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      reject(new Error('Browser kamu tidak mendukung pengenalan suara. Coba gunakan Chrome atau Edge.'));
      return;
    }
    
    // Try two different methods to increase chances of success
    tryDirectTranscription(audioBlob, language)
      .then(transcription => {
        if (transcription) {
          resolve(transcription);
        } else {
          // If direct transcription fails, try playback method
          return tryPlaybackTranscription(audioBlob, language);
        }
      })
      .then(transcription => {
        if (transcription) {
          resolve(transcription);
        } else {
          // Last resort - try with a different language setting
          return tryPlaybackTranscription(audioBlob, 'en-US');
        }
      })
      .then(transcription => {
        if (transcription) {
          resolve(transcription);
        } else {
          reject(new Error('Tidak dapat mengenali suara. Coba berbicara lebih jelas atau lebih dekat dengan mikrofon.'));
        }
      })
      .catch(error => {
        reject(error);
      });
  });
}

/**
 * Attempts to transcribe audio using a direct method (without playback)
 */
async function tryDirectTranscription(audioBlob: Blob, language: string): Promise<string> {
  return new Promise((resolve) => {
    try {
      const SpeechRecognitionConstructor = window.SpeechRecognition || window.webkitSpeechRecognition;
      const recognition = new SpeechRecognitionConstructor();
      
      recognition.lang = language;
      recognition.continuous = true;
      recognition.interimResults = false;
      
      let finalTranscript = '';
      let errorOccurred = false;
      
      recognition.onresult = (event: SpeechRecognitionEvent) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          }
        }
      };
      
      recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
        errorOccurred = true;
        // Don't reject, just mark as error and let onend handle it
      };
      
      recognition.onend = () => {
        if (finalTranscript.trim()) {
          resolve(finalTranscript.trim());
        } else {
          resolve(''); // Return empty string to indicate failure but not error
        }
      };
      
      // Set a timeout to stop recognition after 10 seconds if it doesn't end
      const timeout = setTimeout(() => {
        if (recognition) {
          recognition.stop();
        }
      }, 10000);
      
      // Start recognition
      recognition.start();
      
      // Pass in the audio context to improve recognition
      if (window.AudioContext || (window as any).webkitAudioContext) {
        const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
        const audioContext = new AudioContext();
        
        const reader = new FileReader();
        reader.onload = function() {
          if (reader.result instanceof ArrayBuffer) {
            audioContext.decodeAudioData(reader.result)
              .then(audioBuffer => {
                // The audio buffer is now available for further processing
                // Currently Web Speech API doesn't directly accept audioBuffer
              })
              .catch(error => {
              });
          }
        };
        reader.readAsArrayBuffer(audioBlob);
      }
    } catch (error) {
      resolve(''); // Return empty to try the next method
    }
  });
}

/**
 * Attempts to transcribe audio by playing it back and listening
 */
async function tryPlaybackTranscription(audioBlob: Blob, language: string): Promise<string> {
  return new Promise((resolve) => {
    try {
      // Create audio URL from blob for playback during recognition
      const audioUrl = URL.createObjectURL(audioBlob);
      const audio = new Audio(audioUrl);
      
      // Initialize speech recognition
      const SpeechRecognitionConstructor = window.SpeechRecognition || window.webkitSpeechRecognition;
      const recognition = new SpeechRecognitionConstructor();
      
      recognition.lang = language;
      recognition.continuous = true;
      recognition.interimResults = false;
      
      let finalTranscript = '';
      
      recognition.onresult = (event: SpeechRecognitionEvent) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          }
        }
      };
      
      recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
        // Don't reject, let onend handle it
      };
      
      recognition.onend = () => {
        URL.revokeObjectURL(audioUrl);
        resolve(finalTranscript.trim());
      };
      
      // Increase volume to max
      audio.volume = 1.0;
      
      // Start playback and recognition together
      audio.onplay = () => {
        // Small delay to ensure audio starts playing before recognition
        setTimeout(() => {
          recognition.start();
        }, 100);
      };
      
      audio.onended = () => {
        // Give a small delay to finish processing
        setTimeout(() => {
          recognition.stop();
        }, 500);
      };
      
      audio.play().catch(error => {
        resolve(''); // Return empty to try next method
      });
    } catch (error) {
      resolve(''); // Return empty to try the next method
    }
  });
}
