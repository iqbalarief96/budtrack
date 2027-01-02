import { generateVisionResponse } from './ai'
import { resolveAIConfig } from './ai-settings'

export interface ParsedScaleReport {
  weight?: number | null
  bmi?: number | null
  bodyFat?: number | null
  bodyWater?: number | null
  skeletalMuscle?: number | null
  boneMass?: number | null
  protein?: number | null
  muscleRate?: number | null
  visceralFat?: number | null
  subcutaneousFat?: number | null
  leanBodyMass?: number | null
  bmr?: number | null
  bodyAge?: number | null
  bodyScore?: number | null
  measurementDate?: string | null
  rawNotes?: string | null
}

const SCALE_OCR_PROMPT = `You are a high-precision medical & health body composition data OCR parser.
Analyze this smart scale / body composition report image and extract all numerical metrics into a strictly valid JSON object.

Expected JSON output format:
{
  "weight": 67.3,            // in kg (float)
  "bmi": 23.3,               // float
  "bodyFat": 22.4,           // body fat percentage % (float)
  "bodyWater": 51.3,         // body water percentage % (float, or null)
  "skeletalMuscle": 45.9,    // skeletal muscle percentage % (float, or null)
  "boneMass": 4.0,           // bone mass percentage % (float, or null)
  "protein": 22.3,           // protein percentage % (float, or null)
  "muscleRate": 73.6,        // muscle percentage % (float, or null)
  "visceralFat": 9,          // visceral fat index (integer, or null)
  "subcutaneousFat": 13.5,   // subcutaneous fat in kg (float, or null)
  "leanBodyMass": 52.2,      // lean body mass in kg (float, or null)
  "bmr": 1671,               // Basal Metabolic Rate in kcal (integer, or null)
  "bodyAge": 28,             // metabolic body age (integer, or null)
  "bodyScore": 86,           // overall body score 0-100 (integer, or null)
  "measurementDate": "2026-10-05" // date found on report in YYYY-MM-DD, or null if none
}

RULES:
1. Return ONLY the JSON object. Do not wrap with markdown backticks or explanation.
2. If any metric is missing or not visible in the image, set its value to null.
3. Clean percentage signs (%) and units (kg, kcal) so only numbers are returned.`

export async function parseScaleReportImage(
  imageBase64: string,
  userSettings: any
): Promise<ParsedScaleReport> {
  let responseText = ''
  const aiConfig = resolveAIConfig(userSettings)
  if (!responseText && aiConfig?.provider === 'custom') {
    responseText = await generateVisionResponse({
      prompt: SCALE_OCR_PROMPT,
      imageBase64,
      provider: 'custom',
      apiKey: aiConfig.apiKey,
      model: aiConfig.customEndpoint?.replace(/\/+$/, '') === 'http://127.0.0.1:20128/v1'
        ? process.env.BUDTRACK_SCALE_MODEL || 'ag/gemini-3.8-flash-high' : aiConfig.model,
      customEndpoint: aiConfig.customEndpoint,
    })
  }

  if (!responseText) {
    const provider = userSettings?.provider
    const apiKey = provider === 'openai' ? userSettings.openaiApiKey
      : provider === 'google' ? userSettings.geminiApiKey
      : provider === 'openrouter' ? aiConfig?.apiKey : null
    if (!apiKey || !userSettings.selectedModel) throw new Error('Vision belum dikonfigurasi.')
    responseText = await generateVisionResponse({
      prompt: SCALE_OCR_PROMPT, imageBase64, provider, apiKey, model: userSettings.selectedModel,
    })
  }

  // Clean JSON string
  let cleaned = responseText.trim()
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.replace(/^```json/, '').replace(/```$/, '').trim()
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```/, '').replace(/```$/, '').trim()
  }

  try {
    const parsed = JSON.parse(cleaned)
    return {
      weight: typeof parsed.weight === 'number' ? parsed.weight : null,
      bmi: typeof parsed.bmi === 'number' ? parsed.bmi : null,
      bodyFat: typeof parsed.bodyFat === 'number' ? parsed.bodyFat : null,
      bodyWater: typeof parsed.bodyWater === 'number' ? parsed.bodyWater : null,
      skeletalMuscle: typeof parsed.skeletalMuscle === 'number' ? parsed.skeletalMuscle : null,
      boneMass: typeof parsed.boneMass === 'number' ? parsed.boneMass : null,
      protein: typeof parsed.protein === 'number' ? parsed.protein : null,
      muscleRate: typeof parsed.muscleRate === 'number' ? parsed.muscleRate : null,
      visceralFat: typeof parsed.visceralFat === 'number' ? Math.round(parsed.visceralFat) : null,
      subcutaneousFat: typeof parsed.subcutaneousFat === 'number' ? parsed.subcutaneousFat : null,
      leanBodyMass: typeof parsed.leanBodyMass === 'number' ? parsed.leanBodyMass : null,
      bmr: typeof parsed.bmr === 'number' ? Math.round(parsed.bmr) : null,
      bodyAge: typeof parsed.bodyAge === 'number' ? Math.round(parsed.bodyAge) : null,
      bodyScore: typeof parsed.bodyScore === 'number' ? Math.round(parsed.bodyScore) : null,
      measurementDate: parsed.measurementDate || null,
    }
  } catch (err: any) {
    throw new Error('Gagal mengekstrak JSON dari output AI Vision: ' + err.message)
  }
}
