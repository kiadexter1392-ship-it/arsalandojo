package com.example.util

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.SystemClock
import kotlin.math.abs

/**
 * Real Android sensor push-up counter using Sensor.TYPE_PROXIMITY (primary when phone is
 * placed flat under the chest) with Sensor.TYPE_ACCELEROMETER orientation check & vertical
 * pulse backup if the device lacks a proximity sensor.
 */
class PushUpSensorCounter(
    context: Context,
    private val onRepCounted: () -> Unit,
    private val onDepthChanged: (isDown: Boolean, sensorLabelFa: String) -> Unit
) : SensorEventListener {

    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val proximitySensor: Sensor? = sensorManager.getDefaultSensor(Sensor.TYPE_PROXIMITY)
    private val accelerometer: Sensor? = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

    private var active = false
    private var isNear = false
    private var lastRepTimeMs = 0L

    // Accelerometer fallback state
    private var baselineZ = 9.8f
    private var isDipActive = false
    private var lastAccelRepMs = 0L

    val hasProximitySensor: Boolean get() = proximitySensor != null
    val sensorNameFa: String
        get() = when {
            proximitySensor != null -> "سنسور مجاورت زیر سینه فعال است"
            accelerometer != null -> "شتاب‌سنج حرکتی فعال است (گوشی را روی سینه یا کمر قرار دهید)"
            else -> "سنسور مناسب پیدا نشد؛ از دوربین یا شمارش لمسی استفاده کنید"
        }

    fun start() {
        if (active) return
        active = true
        isNear = false
        isDipActive = false
        lastRepTimeMs = 0L
        lastAccelRepMs = 0L

        if (proximitySensor != null) {
            sensorManager.registerListener(this, proximitySensor, SensorManager.SENSOR_DELAY_GAME)
            onDepthChanged(false, sensorNameFa)
        } else if (accelerometer != null) {
            sensorManager.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_GAME)
            onDepthChanged(false, sensorNameFa)
        } else {
            onDepthChanged(false, sensorNameFa)
        }
    }

    fun stop() {
        if (!active) return
        active = false
        sensorManager.unregisterListener(this)
        onDepthChanged(false, sensorNameFa)
    }

    override fun onSensorChanged(event: SensorEvent?) {
        if (!active || event == null) return
        val now = SystemClock.elapsedRealtime()

        when (event.sensor.type) {
            Sensor.TYPE_PROXIMITY -> {
                val maxRange = proximitySensor?.maximumRange ?: 5f
                val threshold = minOf(maxRange * 0.6f, 4.0f)
                val currentlyNear = event.values[0] < threshold
                if (currentlyNear && !isNear) {
                    isNear = true
                    onDepthChanged(true, "پایین رفتن تشخیص داده شد")
                } else if (!currentlyNear && isNear) {
                    isNear = false
                    if (now - lastRepTimeMs >= 380L) {
                        lastRepTimeMs = now
                        onRepCounted()
                    }
                    onDepthChanged(false, "بالا آمدن • یک تکرار ثبت شد!")
                }
            }
            Sensor.TYPE_ACCELEROMETER -> {
                if (proximitySensor != null) return
                val z = event.values[2]
                baselineZ = baselineZ * 0.92f + z * 0.08f
                val delta = z - baselineZ
                if (!isDipActive && delta < -1.8f && abs(delta) < 12f) {
                    isDipActive = true
                    onDepthChanged(true, "حرکت پایین")
                } else if (isDipActive && delta > 1.3f && now - lastAccelRepMs >= 480L) {
                    isDipActive = false
                    lastAccelRepMs = now
                    onRepCounted()
                    onDepthChanged(false, "بالا آمدن • یک تکرار ثبت شد!")
                }
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}
