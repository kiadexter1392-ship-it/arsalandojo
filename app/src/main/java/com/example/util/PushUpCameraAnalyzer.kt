package com.example.util

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.pose.Pose
import com.google.mlkit.vision.pose.PoseDetection
import com.google.mlkit.vision.pose.PoseDetector
import com.google.mlkit.vision.pose.PoseLandmark
import com.google.mlkit.vision.pose.defaults.PoseDetectorOptions
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2

data class PosePoint(
    val x: Float,
    val y: Float,
    val likelihood: Float
)

data class PoseOverlayFrame(
    val imageWidth: Int = 0,
    val imageHeight: Int = 0,
    val isMirrored: Boolean = true,
    val landmarks: Map<Int, PosePoint> = emptyMap(),
    val elbowAngleDeg: Float? = null,
    val isDownPhase: Boolean = false
) {
    val isBodyDetected: Boolean
        get() = imageWidth > 0 && imageHeight > 0 && landmarks.size >= 4
}

/**
 * Real-time CameraX analyzer powered by on-device ML Kit Pose Detection.
 *
 * Extracts upright body landmarks continuously so the UI can draw a live stick-figure
 * skeleton overlay directly on top of the camera preview, and counts push-up reps
 * using smoothed elbow flexion angles with adaptive hysteresis when a set is running.
 */
class PushUpCameraAnalyzer(
    private val isActiveProvider: () -> Boolean,
    private val isFrontCameraProvider: () -> Boolean,
    private val onPoseUpdated: (PoseOverlayFrame) -> Unit,
    private val onRepCounted: () -> Unit,
    private val onStateChanged: (isDown: Boolean, motionScore: Float, hintFa: String) -> Unit
) : ImageAnalysis.Analyzer {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val isClosed = AtomicBoolean(false)

    private val detector: PoseDetector by lazy {
        val options = PoseDetectorOptions.Builder()
            .setDetectorMode(PoseDetectorOptions.STREAM_MODE)
            .build()
        PoseDetection.getClient(options)
    }

    private var smoothedElbowAngle = -1f
    private var inDownPhase = false
    private var lastRepTimeMs = 0L
    private var lastStateUpdateMs = 0L

    fun resetTracking() {
        smoothedElbowAngle = -1f
        inDownPhase = false
        lastRepTimeMs = 0L
        lastStateUpdateMs = 0L
    }

    fun close() {
        if (isClosed.compareAndSet(false, true)) {
            runCatching { detector.close() }
        }
    }

    @OptIn(ExperimentalGetImage::class)
    override fun analyze(imageProxy: ImageProxy) {
        if (isClosed.get()) {
            imageProxy.close()
            return
        }

        val mediaImage = imageProxy.image
        if (mediaImage == null) {
            imageProxy.close()
            return
        }

        val rotationDegrees = imageProxy.imageInfo.rotationDegrees
        val uprightWidth = if (rotationDegrees == 90 || rotationDegrees == 270) {
            imageProxy.height
        } else {
            imageProxy.width
        }
        val uprightHeight = if (rotationDegrees == 90 || rotationDegrees == 270) {
            imageProxy.width
        } else {
            imageProxy.height
        }
        val mirrored = isFrontCameraProvider()

        val inputImage = try {
            InputImage.fromMediaImage(mediaImage, rotationDegrees)
        } catch (_: Exception) {
            imageProxy.close()
            return
        }

        detector.process(inputImage)
            .addOnSuccessListener { pose ->
                if (!isClosed.get()) {
                    handlePoseResult(pose, uprightWidth, uprightHeight, mirrored)
                }
            }
            .addOnFailureListener {
                if (!isClosed.get()) {
                    mainHandler.post {
                        onPoseUpdated(PoseOverlayFrame(isMirrored = mirrored))
                    }
                }
            }
            .addOnCompleteListener {
                imageProxy.close()
            }
    }

    private fun handlePoseResult(
        pose: Pose,
        uprightWidth: Int,
        uprightHeight: Int,
        mirrored: Boolean
    ) {
        val visibleLandmarks = HashMap<Int, PosePoint>(TRACKED_LANDMARK_TYPES.size)
        for (type in TRACKED_LANDMARK_TYPES) {
            val lm = pose.getPoseLandmark(type) ?: continue
            if (lm.inFrameLikelihood >= DRAW_CONFIDENCE_THRESHOLD) {
                visibleLandmarks[type] = PosePoint(
                    x = lm.position.x,
                    y = lm.position.y,
                    likelihood = lm.inFrameLikelihood
                )
            }
        }

        val elbowAngle = computeAverageElbowAngle(pose)
        val now = SystemClock.elapsedRealtime()
        val isActive = isActiveProvider()

        if (isActive && elbowAngle != null) {
            smoothedElbowAngle = if (smoothedElbowAngle < 0f) {
                elbowAngle
            } else {
                smoothedElbowAngle * 0.55f + elbowAngle * 0.45f
            }

            // Progress rises toward 1f as arms bend down from straight (~165 deg) to bottom (~85 deg)
            val normalizedDepth = ((165f - smoothedElbowAngle) / 80f).coerceIn(0f, 1f)

            if (!inDownPhase && smoothedElbowAngle < DOWN_ANGLE_THRESHOLD) {
                inDownPhase = true
                lastStateUpdateMs = now
                postStateChanged(true, normalizedDepth, "عالی! حالا بالا بیایید")
            } else if (inDownPhase && smoothedElbowAngle > UP_ANGLE_THRESHOLD) {
                inDownPhase = false
                lastStateUpdateMs = now
                if (now - lastRepTimeMs >= MIN_REP_INTERVAL_MS) {
                    lastRepTimeMs = now
                    mainHandler.post { onRepCounted() }
                }
                postStateChanged(false, normalizedDepth, "آفرین! تکرار ثبت شد")
            } else if (now - lastStateUpdateMs >= STATE_UPDATE_INTERVAL_MS) {
                lastStateUpdateMs = now
                val hint = if (inDownPhase) "پایین هستید — فشار بیاورید بالا" else "آماده تکرار بعدی"
                postStateChanged(inDownPhase, normalizedDepth, hint)
            }
        } else if (isActive && visibleLandmarks.size < 4 && now - lastStateUpdateMs >= 300L) {
            lastStateUpdateMs = now
            postStateChanged(false, 0f, "بدن را کامل داخل کادر قرار دهید")
        }

        val frame = PoseOverlayFrame(
            imageWidth = uprightWidth,
            imageHeight = uprightHeight,
            isMirrored = mirrored,
            landmarks = visibleLandmarks,
            elbowAngleDeg = if (smoothedElbowAngle >= 0f && isActive) smoothedElbowAngle else elbowAngle,
            isDownPhase = inDownPhase
        )
        mainHandler.post {
            onPoseUpdated(frame)
        }
    }

    private fun postStateChanged(isDown: Boolean, motionScore: Float, hintFa: String) {
        mainHandler.post {
            onStateChanged(isDown, motionScore, hintFa)
        }
    }

    private fun computeAverageElbowAngle(pose: Pose): Float? {
        val leftAngle = computeSideElbowAngle(
            pose,
            PoseLandmark.LEFT_SHOULDER,
            PoseLandmark.LEFT_ELBOW,
            PoseLandmark.LEFT_WRIST
        )
        val rightAngle = computeSideElbowAngle(
            pose,
            PoseLandmark.RIGHT_SHOULDER,
            PoseLandmark.RIGHT_ELBOW,
            PoseLandmark.RIGHT_WRIST
        )
        return when {
            leftAngle != null && rightAngle != null -> (leftAngle + rightAngle) / 2f
            leftAngle != null -> leftAngle
            rightAngle != null -> rightAngle
            else -> null
        }
    }

    private fun computeSideElbowAngle(
        pose: Pose,
        shoulderType: Int,
        elbowType: Int,
        wristType: Int
    ): Float? {
        val s = pose.getPoseLandmark(shoulderType) ?: return null
        val e = pose.getPoseLandmark(elbowType) ?: return null
        val w = pose.getPoseLandmark(wristType) ?: return null
        if (
            s.inFrameLikelihood < COUNT_CONFIDENCE_THRESHOLD ||
            e.inFrameLikelihood < COUNT_CONFIDENCE_THRESHOLD ||
            w.inFrameLikelihood < COUNT_CONFIDENCE_THRESHOLD
        ) {
            return null
        }

        val radians = atan2(w.position.y - e.position.y, w.position.x - e.position.x) -
            atan2(s.position.y - e.position.y, s.position.x - e.position.x)
        var degrees = abs(radians * 180.0 / PI).toFloat()
        if (degrees > 180f) {
            degrees = 360f - degrees
        }
        return degrees
    }

    companion object {
        private const val DRAW_CONFIDENCE_THRESHOLD = 0.45f
        private const val COUNT_CONFIDENCE_THRESHOLD = 0.55f
        private const val DOWN_ANGLE_THRESHOLD = 105f
        private const val UP_ANGLE_THRESHOLD = 142f
        private const val MIN_REP_INTERVAL_MS = 420L
        private const val STATE_UPDATE_INTERVAL_MS = 120L

        private val TRACKED_LANDMARK_TYPES = intArrayOf(
            PoseLandmark.NOSE,
            PoseLandmark.LEFT_EYE,
            PoseLandmark.RIGHT_EYE,
            PoseLandmark.LEFT_EAR,
            PoseLandmark.RIGHT_EAR,
            PoseLandmark.LEFT_SHOULDER,
            PoseLandmark.RIGHT_SHOULDER,
            PoseLandmark.LEFT_ELBOW,
            PoseLandmark.RIGHT_ELBOW,
            PoseLandmark.LEFT_WRIST,
            PoseLandmark.RIGHT_WRIST,
            PoseLandmark.LEFT_HIP,
            PoseLandmark.RIGHT_HIP,
            PoseLandmark.LEFT_KNEE,
            PoseLandmark.RIGHT_KNEE,
            PoseLandmark.LEFT_ANKLE,
            PoseLandmark.RIGHT_ANKLE
        )
    }
}
