package com.example.util

import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.SystemClock
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import kotlin.math.abs

/**
 * Real-time CameraX ImageAnalysis analyzer for push-up counting.
 *
 * Uses center-region luminance & vertical motion tracking with adaptive hysteresis
 * to count down/up cycles live on-device, while keeping a chronological rolling buffer
 * of downscaled JPEG-friendly Bitmaps (<= 384px wide) for high-accuracy Gemini AI verification.
 */
class PushUpCameraAnalyzer(
    private val isActiveProvider: () -> Boolean,
    private val onRepCounted: () -> Unit,
    private val onStateChanged: (isDown: Boolean, motionScore: Float) -> Unit,
    private val maxKeyframes: Int = 14
) : ImageAnalysis.Analyzer {

    private var smoothedLuma = -1f
    private var baselineLuma = -1f
    private var inDownPhase = false
    private var lastRepTimeMs = 0L
    private var lastKeyframeMs = 0L
    private var lastStateUpdateMs = 0L

    private val keyframesLock = Any()
    private val keyframes = ArrayDeque<Bitmap>()

    fun clearKeyframes() {
        synchronized(keyframesLock) {
            keyframes.clear()
        }
        smoothedLuma = -1f
        baselineLuma = -1f
        inDownPhase = false
        lastRepTimeMs = 0L
        lastKeyframeMs = 0L
    }

    fun snapshotKeyframes(): List<Bitmap> = synchronized(keyframesLock) {
        keyframes.toList()
    }

    fun keyframeCount(): Int = synchronized(keyframesLock) { keyframes.size }

    override fun analyze(image: ImageProxy) {
        try {
            if (!isActiveProvider()) return

            val yPlane = image.planes.firstOrNull() ?: return
            val buffer = yPlane.buffer
            val rowStride = yPlane.rowStride
            val pixelStride = yPlane.pixelStride
            val width = image.width
            val height = image.height

            // Sample central 50% horizontal x 60% vertical band (athlete's torso/head motion zone)
            val startX = width / 4
            val endX = (width * 3) / 4
            val startY = height / 5
            val endY = (height * 4) / 5
            val step = 6

            var sum = 0L
            var count = 0
            for (y in startY until endY step step) {
                val rowOffset = y * rowStride
                for (x in startX until endX step step) {
                    val idx = rowOffset + x * pixelStride
                    if (idx in 0 until buffer.limit()) {
                        sum += (buffer.get(idx).toInt() and 0xFF)
                        count++
                    }
                }
            }
            if (count == 0) return

            val meanLuma = sum.toFloat() / count.toFloat()
            if (smoothedLuma < 0f) {
                smoothedLuma = meanLuma
                baselineLuma = meanLuma
                return
            }

            smoothedLuma = smoothedLuma * 0.65f + meanLuma * 0.35f
            baselineLuma = baselineLuma * 0.96f + smoothedLuma * 0.04f

            val deviation = abs(smoothedLuma - baselineLuma)
            val normalizedMotion = (deviation / 22f).coerceIn(0f, 1f)
            val now = SystemClock.elapsedRealtime()

            // Adaptive hysteresis loop: strong change enters DOWN phase, returning near baseline counts rep
            if (!inDownPhase && deviation > 9.5f) {
                inDownPhase = true
                onStateChanged(true, normalizedMotion)
                captureKeyframeIfDue(image, now, force = true)
            } else if (inDownPhase && deviation < 4.5f) {
                inDownPhase = false
                if (now - lastRepTimeMs >= 420L) {
                    lastRepTimeMs = now
                    onRepCounted()
                }
                onStateChanged(false, normalizedMotion)
                captureKeyframeIfDue(image, now, force = false)
            } else {
                if (now - lastStateUpdateMs >= 140L) {
                    lastStateUpdateMs = now
                    onStateChanged(inDownPhase, normalizedMotion)
                }
                if (now - lastKeyframeMs >= 1600L) {
                    captureKeyframeIfDue(image, now, force = false)
                }
            }
        } finally {
            image.close()
        }
    }

    private fun captureKeyframeIfDue(image: ImageProxy, nowMs: Long, force: Boolean) {
        val minGap = if (force) 650L else 1200L
        if (nowMs - lastKeyframeMs < minGap) return
        lastKeyframeMs = nowMs

        val rawBitmap = runCatching { image.toBitmap() }.getOrNull() ?: return
        val rotated = rotateAndScale(rawBitmap, image.imageInfo.rotationDegrees.toFloat(), 360)
        if (rotated !== rawBitmap) rawBitmap.recycle()

        synchronized(keyframesLock) {
            if (keyframes.size >= maxKeyframes) {
                // Keep evenly distributed coverage across the entire set
                val dropIndex = if (keyframes.size > 4) 1 + (keyframes.size / 3) else 0
                val list = keyframes.toMutableList()
                list.removeAt(dropIndex.coerceIn(0, list.lastIndex))
                keyframes.clear()
                keyframes.addAll(list)
            }
            keyframes.addLast(rotated)
        }
    }

    private fun rotateAndScale(source: Bitmap, rotationDegrees: Float, maxSide: Int): Bitmap {
        val w = source.width.coerceAtLeast(1)
        val h = source.height.coerceAtLeast(1)
        val scale = (maxSide.toFloat() / maxOf(w, h).toFloat()).coerceAtMost(1f)
        if (scale >= 0.99f && rotationDegrees == 0f) return source

        val matrix = Matrix().apply {
            if (scale < 0.99f) postScale(scale, scale)
            if (rotationDegrees != 0f) postRotate(rotationDegrees)
        }
        return runCatching {
            Bitmap.createBitmap(source, 0, 0, w, h, matrix, true)
        }.getOrDefault(source)
    }
}
