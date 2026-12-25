package com.example.data

import android.graphics.Bitmap
import android.util.Log
import com.google.firebase.Firebase
import com.google.firebase.ai.GenerativeModel
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.QuotaExceededException
import com.google.firebase.ai.type.RequestTimeoutException
import com.google.firebase.ai.type.Schema
import com.google.firebase.ai.type.ServerException
import com.google.firebase.ai.type.ThinkingLevel
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.generationConfig
import com.google.firebase.ai.type.thinkingConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withTimeout
import org.json.JSONObject

private const val TAG = "PushUpAiAnalyzer"
private const val PRIMARY_MODEL_NAME = "gemini-4-hydrogen"
private const val FALLBACK_MODEL_NAME = "gemini-3.5-flash-lite"
private const val PRIMARY_TIMEOUT_MS = 25_000L
private const val FALLBACK_TIMEOUT_MS = 35_000L

private val TRANSIENT_HTTP_STATUS_REGEX = Regex("\\b(?:429|503|504)\\b")
private val NON_TRANSIENT_HTTP_STATUS_REGEX = Regex("\\b(?:400|401|403)\\b")
private val TRANSIENT_SERVER_ERROR_PHRASES = listOf(
    "unavailable",
    "overloaded",
    "high demand",
    "resource exhausted",
    "resource_exhausted",
    "quota",
    "rate limit",
    "too many requests",
    "deadline exceeded",
)

private val pushUpVerificationSchema = Schema.obj(
    properties = mapOf(
        "verifiedReps" to Schema.integer(description = "Total valid full push-up repetitions visible across the chronological frames."),
        "formScore" to Schema.integer(description = "Overall form quality score from 0 to 100."),
        "depthNoteFa" to Schema.string(description = "Short Persian note on push-up depth."),
        "postureNoteFa" to Schema.string(description = "Short Persian note on back/elbow posture."),
        "summaryFa" to Schema.string(description = "Concise motivating Persian coaching summary (max 2 sentences)."),
        "confidence" to Schema.enumeration(
            values = listOf("HIGH", "MEDIUM", "LOW"),
            description = "Confidence level based on camera angle and clarity."
        )
    )
)

class PushUpAiAnalyzer {
    private fun createModel(modelName: String, level: ThinkingLevel): GenerativeModel =
        Firebase.ai.generativeModel(
            modelName = modelName,
            generationConfig = generationConfig {
                responseMimeType = "application/json"
                responseSchema = pushUpVerificationSchema
                maxOutputTokens = 4096
                thinkingConfig = thinkingConfig {
                    thinkingLevel = level
                }
            },
            systemInstruction = content {
                text(
                    "You are an expert martial arts and calisthenics referee at Arslan Dojo. " +
                        "Inspect the chronological push-up frames carefully. Count only genuine " +
                        "full repetitions (clear transition down and push back up). Return realistic " +
                        "formScore (0-100) and concise, motivating Persian feedback."
                )
            }
        )

    private val primaryModel by lazy {
        createModel(PRIMARY_MODEL_NAME, ThinkingLevel.LOW)
    }

    private val fallbackModel by lazy {
        createModel(FALLBACK_MODEL_NAME, ThinkingLevel.MINIMAL)
    }

    private fun isTransientAiFailure(e: Exception): Boolean {
        if (e is RequestTimeoutException || e is QuotaExceededException) return true
        if (e is ServerException) {
            val message = e.message.orEmpty().lowercase()
            if ("app check" in message || NON_TRANSIENT_HTTP_STATUS_REGEX.containsMatchIn(message)) {
                return false
            }
            return TRANSIENT_HTTP_STATUS_REGEX.containsMatchIn(message) ||
                TRANSIENT_SERVER_ERROR_PHRASES.any { it in message }
        }
        return false
    }

    private suspend fun runWithFallback(
        block: suspend (GenerativeModel, String) -> String
    ): Pair<String, String> {
        try {
            val json = withTimeout(PRIMARY_TIMEOUT_MS) { block(primaryModel, PRIMARY_MODEL_NAME) }
            return json to PRIMARY_MODEL_NAME
        } catch (e: TimeoutCancellationException) {
            currentCoroutineContext().ensureActive()
            Log.w(TAG, "Primary model timed out after ${PRIMARY_TIMEOUT_MS}ms; failing over", e)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (!isTransientAiFailure(e)) throw e
            Log.w(TAG, "Primary model hit transient error; failing over", e)
        }
        val fallbackJson = withTimeout(FALLBACK_TIMEOUT_MS) { block(fallbackModel, FALLBACK_MODEL_NAME) }
        return fallbackJson to FALLBACK_MODEL_NAME
    }

    /**
     * Analyzes chronological camera keyframes via Firebase AI Logic (Gemini) and returns
     * verified push-up count, form score, and Persian coaching notes.
     */
    suspend fun verifyPushUpFrames(
        frames: List<Bitmap>,
        liveDetectedReps: Int,
        durationSeconds: Int
    ): PushUpAiVerificationResult {
        require(frames.isNotEmpty()) { "حداقل یک تصویر از تمرین برای بررسی هوش مصنوعی لازم است." }
        val boundedFrames = frames.takeLast(14)

        val prompt = content {
            text(
                "These ${boundedFrames.size} chronological frames were captured during a " +
                    "${durationSeconds}s push-up set. The on-device motion detector estimated " +
                    "$liveDetectedReps reps. Count the actual complete push-up reps visible in " +
                    "the sequence, evaluate depth and back/elbow posture, and write Persian notes. " +
                    "If the frames are too sparse to observe every rep between shots, carefully " +
                    "reconcile the visible transitions with the motion estimate without inventing " +
                    "extra reps."
            )
            boundedFrames.forEachIndexed { index, bitmap ->
                text("Frame ${index + 1}/${boundedFrames.size}:")
                image(bitmap)
            }
        }

        val (jsonString, modelUsed) = runWithFallback { model, _ ->
            val buffer = StringBuilder()
            model.generateContentStream(prompt).collect { chunk ->
                val delta = chunk.text
                if (!delta.isNullOrEmpty()) {
                    buffer.append(delta)
                }
            }
            buffer.toString()
        }

        if (jsonString.isBlank()) {
            throw IllegalStateException("پاسخ هوش مصنوعی خالی بود. لطفاً دوباره تلاش کنید.")
        }

        val json = JSONObject(jsonString)
        val verifiedReps = json.optInt("verifiedReps", liveDetectedReps).coerceIn(0, 2000)
        val formScore = json.optInt("formScore", 75).coerceIn(0, 100)
        val depthNoteFa = json.optString("depthNoteFa", "عمق حرکت بررسی شد.").trim()
        val postureNoteFa = json.optString("postureNoteFa", "راستای بدن و آرنج بررسی شد.").trim()
        val summaryFa = json.optString("summaryFa", "تحلیل حرکت با موفقیت انجام شد.").trim()
        val confidence = json.optString("confidence", "MEDIUM").uppercase()

        return PushUpAiVerificationResult(
            verifiedReps = verifiedReps,
            formScore = formScore,
            depthNoteFa = depthNoteFa,
            postureNoteFa = postureNoteFa,
            summaryFa = summaryFa,
            confidence = confidence,
            modelUsed = modelUsed
        )
    }

    fun toUserFriendlyMessage(error: Throwable): String {
        val raw = error.message.orEmpty().lowercase()
        return when {
            error is TimeoutCancellationException ->
                "زمان بررسی هوش مصنوعی به پایان رسید. لطفاً با اینترنت پایدار دوباره تلاش کنید."
            "app check" in raw || "403" in raw ->
                "تایید امنیتی App Check برای جمنای ناموفق بود. لطفاً دوباره امتحان کنید."
            "429" in raw || "quota" in raw || "resource_exhausted" in raw ->
                "سهمیه لحظه‌ای جمنای پر است. چند ثانیه صبر کنید و دوباره امتحان کنید."
            error.message?.contains(Regex("[\\u0600-\\u06FF]")) == true ->
                error.message!!
            else ->
                "خطا در تحلیل هوش مصنوعی: ${error.localizedMessage ?: "لطفاً دوباره تلاش کنید."}"
        }
    }
}
