package com.example.ui.screens

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Cameraswitch
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.FitnessCenter
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.Sensors
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.TouchApp
import androidx.compose.material.icons.filled.Videocam
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.example.R
import com.example.data.PushUpMode
import com.example.data.PushUpSessionDoc
import com.example.ui.theme.DojoGlassCardFrost
import com.example.ui.theme.DojoGold
import com.example.ui.theme.DojoGoldDark
import com.example.ui.theme.DojoGreen
import com.example.ui.theme.DojoGreenSoft
import com.example.ui.theme.DojoInk
import com.example.ui.theme.DojoMuted
import com.example.ui.theme.DojoPurpleBorderGlow
import com.example.ui.theme.DojoPurpleImperial
import com.example.ui.theme.DojoPurpleOrchid
import com.example.ui.theme.DojoPurpleRoyal
import com.example.ui.theme.DojoRed
import com.example.ui.viewmodel.AiCheckState
import com.example.ui.viewmodel.PushUpArenaViewModel
import com.example.util.JalaliCalendar
import com.example.util.PoseOverlayFrame
import com.example.util.PushUpCameraAnalyzer
import com.example.util.PushUpSensorCounter
import com.google.mlkit.vision.pose.PoseLandmark
import java.util.concurrent.Executors
import kotlin.math.hypot
import kotlin.math.roundToInt

private val STICK_FIGURE_BONES = listOf(
    PoseLandmark.LEFT_SHOULDER to PoseLandmark.RIGHT_SHOULDER,
    PoseLandmark.LEFT_SHOULDER to PoseLandmark.LEFT_ELBOW,
    PoseLandmark.LEFT_ELBOW to PoseLandmark.LEFT_WRIST,
    PoseLandmark.RIGHT_SHOULDER to PoseLandmark.RIGHT_ELBOW,
    PoseLandmark.RIGHT_ELBOW to PoseLandmark.RIGHT_WRIST,
    PoseLandmark.LEFT_SHOULDER to PoseLandmark.LEFT_HIP,
    PoseLandmark.RIGHT_SHOULDER to PoseLandmark.RIGHT_HIP,
    PoseLandmark.LEFT_HIP to PoseLandmark.RIGHT_HIP,
    PoseLandmark.LEFT_HIP to PoseLandmark.LEFT_KNEE,
    PoseLandmark.LEFT_KNEE to PoseLandmark.LEFT_ANKLE,
    PoseLandmark.RIGHT_HIP to PoseLandmark.RIGHT_KNEE,
    PoseLandmark.RIGHT_KNEE to PoseLandmark.RIGHT_ANKLE
)

private val STICK_FIGURE_JOINTS = intArrayOf(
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

@Composable
internal fun PushUpPlayTab(
    viewModel: PushUpArenaViewModel,
    selectedMode: PushUpMode,
    targetSeconds: Int,
    isRunning: Boolean,
    elapsedSeconds: Int,
    repCount: Int,
    isPhaseDown: Boolean,
    motionLevel: Float,
    sensorHintFa: String,
    aiState: AiCheckState,
    isSaving: Boolean,
    activeDuelId: String?,
    recentSessions: List<PushUpSessionDoc>
) {
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val lifecycleOwner = LocalLifecycleOwner.current

    var hasCameraPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        )
    }
    var useFrontCamera by remember { mutableStateOf(true) }
    var poseFrame by remember { mutableStateOf(PoseOverlayFrame()) }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasCameraPermission = granted
    }

    val isRunningRef = remember { mutableStateOf(isRunning) }
    isRunningRef.value = isRunning

    val useFrontCameraRef = remember { mutableStateOf(useFrontCamera) }
    useFrontCameraRef.value = useFrontCamera

    val cameraAnalyzer = remember {
        PushUpCameraAnalyzer(
            isActiveProvider = { isRunningRef.value },
            isFrontCameraProvider = { useFrontCameraRef.value },
            onPoseUpdated = { frame ->
                poseFrame = frame
            },
            onRepCounted = {
                viewModel.incrementRep()
                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
            },
            onStateChanged = { isDown, motion, hint ->
                viewModel.updateDetectionState(
                    isDown = isDown,
                    motion = motion,
                    hintFa = hint
                )
            }
        )
    }

    DisposableEffect(cameraAnalyzer) {
        onDispose {
            cameraAnalyzer.close()
        }
    }

    val sensorCounter = remember(context) {
        PushUpSensorCounter(
            context = context,
            onRepCounted = {
                viewModel.incrementRep()
                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
            },
            onDepthChanged = { isDown, hint ->
                viewModel.updateDetectionState(isDown = isDown, motion = if (isDown) 1f else 0f, hintFa = hint)
            }
        )
    }

    DisposableEffect(isRunning, selectedMode) {
        if (isRunning && selectedMode == PushUpMode.SENSOR) {
            sensorCounter.start()
        } else {
            sensorCounter.stop()
        }
        onDispose {
            sensorCounter.stop()
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (activeDuelId != null) {
            item(key = "active_duel_banner") {
                Surface(
                    shape = RoundedCornerShape(18.dp),
                    color = DojoGold.copy(alpha = 0.22f),
                    border = BorderStroke(1.dp, DojoGoldDark.copy(alpha = 0.55f))
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                imageVector = Icons.Default.FitnessCenter,
                                contentDescription = null,
                                tint = DojoGoldDark,
                                modifier = Modifier.size(20.dp)
                            )
                            Text(
                                text = "حالت دوئل ۱ به ۱ فعال است • رکورد شما مستقیماً در دوئل و لیدربرد ثبت می‌شود",
                                style = MaterialTheme.typography.bodySmall,
                                fontWeight = FontWeight.SemiBold,
                                color = DojoInk
                            )
                        }
                        IconButton(
                            onClick = { viewModel.clearActiveDuel() },
                            modifier = Modifier.testTag("cancel_active_duel_mode_btn")
                        ) {
                            Icon(
                                imageVector = Icons.Default.Close,
                                contentDescription = "خروج از حالت دوئل",
                                tint = DojoInk
                            )
                        }
                    }
                }
            }
        }

        // Mode picker
        item(key = "mode_selector") {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                ModeChip(
                    label = PushUpMode.CAMERA_AI.labelFa,
                    icon = Icons.Default.Videocam,
                    selected = selectedMode == PushUpMode.CAMERA_AI,
                    tag = "mode_camera_ai_chip",
                    onClick = { viewModel.selectMode(PushUpMode.CAMERA_AI) }
                )
                ModeChip(
                    label = PushUpMode.SENSOR.labelFa,
                    icon = Icons.Default.Sensors,
                    selected = selectedMode == PushUpMode.SENSOR,
                    tag = "mode_sensor_chip",
                    onClick = { viewModel.selectMode(PushUpMode.SENSOR) }
                )
                ModeChip(
                    label = PushUpMode.MANUAL.labelFa,
                    icon = Icons.Default.TouchApp,
                    selected = selectedMode == PushUpMode.MANUAL,
                    tag = "mode_manual_chip",
                    onClick = { viewModel.selectMode(PushUpMode.MANUAL) }
                )
            }
        }

        // Duration selector
        item(key = "timer_selector") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                val options = listOf(30 to "۳۰ ثانیه", 60 to "۶۰ ثانیه", 120 to "۲ دقیقه", 0 to "آزاد")
                options.forEach { (sec, label) ->
                    val selected = targetSeconds == sec
                    Surface(
                        onClick = { viewModel.selectTargetSeconds(sec) },
                        enabled = !isRunning && activeDuelId == null,
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                            .testTag("timer_opt_$sec"),
                        shape = RoundedCornerShape(14.dp),
                        color = if (selected) DojoPurpleRoyal else DojoGlassCardFrost,
                        contentColor = if (selected) Color.White else DojoInk,
                        border = BorderStroke(
                            1.dp,
                            if (selected) DojoPurpleRoyal else DojoPurpleBorderGlow
                        )
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text(
                                text = label,
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium
                            )
                        }
                    }
                }
            }
        }

        // Live detector surface (Camera + Stick-Figure Skeleton / Sensor / Manual)
        item(key = "live_stage") {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(24.dp),
                color = DojoGlassCardFrost,
                border = BorderStroke(1.dp, DojoPurpleBorderGlow)
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    when (selectedMode) {
                        PushUpMode.CAMERA_AI -> {
                            if (hasCameraPermission) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(320.dp)
                                        .clip(RoundedCornerShape(18.dp))
                                        .background(Color.Black)
                                ) {
                                    CameraPreviewSurface(
                                        lifecycleOwner = lifecycleOwner,
                                        useFrontCamera = useFrontCamera,
                                        analyzer = cameraAnalyzer,
                                        modifier = Modifier.fillMaxSize()
                                    )

                                    if (poseFrame.isBodyDetected) {
                                        PushUpSkeletonOverlay(
                                            frame = poseFrame,
                                            isPhaseDown = isPhaseDown || poseFrame.isDownPhase,
                                            isRunning = isRunning,
                                            modifier = Modifier
                                                .fillMaxSize()
                                                .testTag("pushup_skeleton_overlay")
                                        )
                                    }

                                    // Overlay status & camera switch
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(10.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Surface(
                                            shape = RoundedCornerShape(12.dp),
                                            color = DojoInk.copy(alpha = 0.72f)
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                Box(
                                                    modifier = Modifier
                                                        .size(8.dp)
                                                        .clip(CircleShape)
                                                        .background(
                                                            when {
                                                                poseFrame.isBodyDetected && isPhaseDown -> DojoGold
                                                                poseFrame.isBodyDetected -> DojoGreen
                                                                else -> DojoGold
                                                            }
                                                        )
                                                )
                                                Text(
                                                    text = when {
                                                        poseFrame.isBodyDetected && isRunning -> "در حال شمارش • بدن در کادر"
                                                        poseFrame.isBodyDetected -> "بدن تشخیص داده شد"
                                                        isRunning -> "در جستجوی بدن..."
                                                        else -> "دوربین آماده"
                                                    },
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = Color.White
                                                )
                                            }
                                        }

                                        IconButton(
                                            onClick = {
                                                val nextFront = !useFrontCamera
                                                useFrontCamera = nextFront
                                                poseFrame = PoseOverlayFrame(isMirrored = nextFront)
                                            },
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(DojoInk.copy(alpha = 0.6f))
                                                .testTag("switch_camera_btn")
                                        ) {
                                            Icon(
                                                imageVector = Icons.Default.Cameraswitch,
                                                contentDescription = "تغییر دوربین جلو و عقب",
                                                tint = Color.White
                                            )
                                        }
                                    }

                                    // Bottom status & depth indicator
                                    Column(
                                        modifier = Modifier
                                            .align(Alignment.BottomCenter)
                                            .fillMaxWidth()
                                            .background(
                                                Brush.verticalGradient(
                                                    listOf(Color.Transparent, DojoInk.copy(alpha = 0.80f))
                                                )
                                            )
                                            .padding(horizontal = 12.dp, vertical = 10.dp),
                                        verticalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        val angleText = poseFrame.elbowAngleDeg?.let {
                                            "زاویه آرنج: ${JalaliCalendar.faNum(it.roundToInt())}° • "
                                        }.orEmpty()
                                        Text(
                                            text = when {
                                                isRunning -> angleText + sensorHintFa
                                                poseFrame.isBodyDetected -> angleText + "چوب‌خط بدن فعال است — آماده شروع"
                                                else -> "گوشی را طوری قرار دهید که کل بدن شما داخل کادر باشد"
                                            },
                                            style = MaterialTheme.typography.labelSmall,
                                            color = Color.White
                                        )
                                        LinearProgressIndicator(
                                            progress = { motionLevel },
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .height(6.dp)
                                                .clip(RoundedCornerShape(3.dp)),
                                            color = if (isPhaseDown) DojoGold else DojoGreen,
                                            trackColor = Color.White.copy(alpha = 0.25f)
                                        )
                                    }
                                }
                            } else {
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(vertical = 18.dp, horizontal = 12.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.Videocam,
                                        contentDescription = null,
                                        tint = DojoPurpleRoyal,
                                        modifier = Modifier.size(44.dp)
                                    )
                                    Text(
                                        text = stringResource(R.string.arena_camera_permission_title),
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold,
                                        color = DojoInk,
                                        textAlign = TextAlign.Center
                                    )
                                    Text(
                                        text = stringResource(R.string.arena_camera_permission_body),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = DojoMuted,
                                        textAlign = TextAlign.Center
                                    )
                                    Button(
                                        onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                                        modifier = Modifier
                                            .height(48.dp)
                                            .testTag("grant_camera_permission_btn"),
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = DojoPurpleRoyal,
                                            contentColor = Color.White
                                        )
                                    ) {
                                        Text(stringResource(R.string.arena_camera_permission_btn))
                                    }
                                }
                            }
                        }

                        PushUpMode.SENSOR -> {
                            Surface(
                                shape = RoundedCornerShape(16.dp),
                                color = DojoPurpleRoyal.copy(alpha = 0.08f),
                                border = BorderStroke(1.dp, DojoPurpleBorderGlow)
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.Sensors,
                                        contentDescription = null,
                                        tint = if (isPhaseDown) DojoGoldDark else DojoPurpleRoyal,
                                        modifier = Modifier.size(28.dp)
                                    )
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = sensorCounter.sensorNameFa,
                                            style = MaterialTheme.typography.labelLarge,
                                            fontWeight = FontWeight.Bold,
                                            color = DojoInk
                                        )
                                        Text(
                                            text = "گوشی را روی زمین زیر سینه قرار دهید؛ هر بار پایین رفتن و بالا آمدن خودکار شمارش می‌شود.",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = DojoMuted
                                        )
                                    }
                                }
                            }
                        }

                        PushUpMode.MANUAL -> {
                            Text(
                                text = "پس از هر شنا دایره بزرگ زیر را لمس کنید",
                                style = MaterialTheme.typography.bodySmall,
                                color = DojoMuted
                            )
                        }
                    }

                    // Big animated counter ring
                    val ringScale by animateFloatAsState(
                        targetValue = if (isPhaseDown) 0.94f else 1f,
                        animationSpec = spring(stiffness = Spring.StiffnessMedium),
                        label = "rep_scale"
                    )
                    val ringColor by animateColorAsState(
                        targetValue = when {
                            isPhaseDown -> DojoGold
                            isRunning -> DojoPurpleRoyal
                            else -> DojoPurpleImperial
                        },
                        label = "rep_color"
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceEvenly
                    ) {
                        IconButton(
                            onClick = { viewModel.decrementRep() },
                            enabled = repCount > 0,
                            modifier = Modifier
                                .size(52.dp)
                                .clip(CircleShape)
                                .background(DojoPurpleRoyal.copy(alpha = 0.1f))
                                .testTag("rep_decrement_btn")
                        ) {
                            Icon(
                                imageVector = Icons.Default.Remove,
                                contentDescription = "کاهش یک تکرار",
                                tint = DojoPurpleRoyal
                            )
                        }

                        Box(
                            modifier = Modifier
                                .size(136.dp)
                                .scale(ringScale)
                                .clip(CircleShape)
                                .background(
                                    Brush.radialGradient(
                                        listOf(ringColor, DojoPurpleImperial)
                                    )
                                )
                                .clickable {
                                    viewModel.incrementRep()
                                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                }
                                .testTag("rep_tap_circle"),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                val displayReps = (aiState as? AiCheckState.Verified)?.result?.verifiedReps ?: repCount
                                Text(
                                    text = JalaliCalendar.faNum(displayReps),
                                    fontSize = 42.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                    color = Color.White
                                )
                                val remaining = if (targetSeconds > 0) (targetSeconds - elapsedSeconds).coerceAtLeast(0) else elapsedSeconds
                                Text(
                                    text = if (targetSeconds > 0) "${JalaliCalendar.faNum(remaining)} ثانیه مانده" else "${JalaliCalendar.faNum(remaining)} ثانیه",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Color.White.copy(alpha = 0.88f)
                                )
                            }
                        }

                        IconButton(
                            onClick = {
                                viewModel.incrementRep()
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                            },
                            modifier = Modifier
                                .size(52.dp)
                                .clip(CircleShape)
                                .background(DojoPurpleRoyal.copy(alpha = 0.1f))
                                .testTag("rep_increment_btn")
                        ) {
                            Icon(
                                imageVector = Icons.Default.Add,
                                contentDescription = "افزودن یک تکرار",
                                tint = DojoPurpleRoyal
                            )
                        }
                    }

                    // Primary Start/Stop & Reset row
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Button(
                            onClick = {
                                if (isRunning) {
                                    viewModel.stopSet()
                                } else {
                                    if (elapsedSeconds == 0 && selectedMode == PushUpMode.CAMERA_AI) {
                                        cameraAnalyzer.resetTracking()
                                    }
                                    viewModel.startSet()
                                }
                            },
                            modifier = Modifier
                                .weight(1f)
                                .height(48.dp)
                                .testTag("start_stop_set_btn"),
                            shape = RoundedCornerShape(14.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = if (isRunning) DojoRed else DojoPurpleRoyal,
                                contentColor = Color.White
                            )
                        ) {
                            Icon(
                                imageVector = if (isRunning) Icons.Default.Stop else Icons.Default.PlayArrow,
                                contentDescription = null,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = if (isRunning) "توقف" else "شروع شنا زدن با بال",
                                fontWeight = FontWeight.Bold
                            )
                        }

                        OutlinedButton(
                            onClick = {
                                cameraAnalyzer.resetTracking()
                                viewModel.resetSet()
                            },
                            modifier = Modifier
                                .height(48.dp)
                                .testTag("reset_set_btn"),
                            shape = RoundedCornerShape(14.dp),
                            border = BorderStroke(1.dp, DojoPurpleBorderGlow)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Refresh,
                                contentDescription = "صفر کردن",
                                tint = DojoInk,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }

                    // Save to monthly leaderboard / duel button
                    val repsToSave = (aiState as? AiCheckState.Verified)?.result?.verifiedReps ?: repCount
                    Button(
                        onClick = { viewModel.saveCurrentSession() },
                        enabled = repsToSave > 0 && !isSaving,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp)
                            .testTag("save_pushup_record_btn"),
                        shape = RoundedCornerShape(16.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = DojoGoldDark,
                            contentColor = Color.White
                        )
                    ) {
                        if (isSaving) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                strokeWidth = 2.dp,
                                color = Color.White
                            )
                        } else {
                            Icon(
                                imageVector = Icons.Default.CheckCircle,
                                contentDescription = null,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = if (activeDuelId != null) {
                                    "ثبت ${JalaliCalendar.faNum(repsToSave)} شنا در دوئل و لیدربرد"
                                } else {
                                    "ثبت ${JalaliCalendar.faNum(repsToSave)} شنا در لیدربرد ماهانه"
                                },
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }
        }

        // Personal recent records
        item(key = "recent_header") {
            Text(
                text = "سوابق اخیر من",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = DojoInk,
                modifier = Modifier.padding(top = 6.dp)
            )
        }

        if (recentSessions.isEmpty()) {
            item(key = "recent_empty") {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    color = DojoGlassCardFrost,
                    border = BorderStroke(1.dp, DojoPurpleBorderGlow)
                ) {
                    Text(
                        text = "هنوز ست شنایی ثبت نکرده‌اید. اولین رکورد ماهانه خودتان را همین حالا شروع کنید!",
                        style = MaterialTheme.typography.bodySmall,
                        color = DojoMuted,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(18.dp)
                    )
                }
            }
        } else {
            items(recentSessions.take(10), key = { it.id.ifBlank { "${it.createdAt}-${it.reps}" } }) { session ->
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    color = DojoGlassCardFrost,
                    border = BorderStroke(1.dp, DojoPurpleBorderGlow.copy(alpha = 0.5f))
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp), modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    text = "${JalaliCalendar.faNum(session.reps)} شنا",
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = DojoInk
                                )
                                if (session.aiVerified) {
                                    Surface(
                                        shape = RoundedCornerShape(8.dp),
                                        color = DojoGreenSoft
                                    ) {
                                        Text(
                                            text = "فرم ${JalaliCalendar.faNum(session.formScore)}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = DojoGreen,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                        )
                                    }
                                }
                            }
                            Text(
                                text = "${session.resolvedMode().shortFa} • ${JalaliCalendar.faNum(session.durationSeconds)} ثانیه" +
                                    (session.createdAt?.toDate()?.time?.let { " • ${JalaliCalendar.formatJalaliShort(it)}" } ?: ""),
                                style = MaterialTheme.typography.bodySmall,
                                color = DojoMuted
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PushUpSkeletonOverlay(
    frame: PoseOverlayFrame,
    isPhaseDown: Boolean,
    isRunning: Boolean,
    modifier: Modifier = Modifier
) {
    val boneColor = when {
        isPhaseDown -> DojoGold
        isRunning -> DojoGreen
        else -> DojoPurpleOrchid
    }

    Canvas(modifier = modifier) {
        val srcW = frame.imageWidth.toFloat()
        val srcH = frame.imageHeight.toFloat()
        if (srcW <= 0f || srcH <= 0f) return@Canvas

        // Match PreviewView.ScaleType.FILL_CENTER projection
        val scale = maxOf(size.width / srcW, size.height / srcH)
        val offsetX = (size.width - srcW * scale) / 2f
        val offsetY = (size.height - srcH * scale) / 2f

        fun mapPoint(type: Int): Offset? {
            val pt = frame.landmarks[type] ?: return null
            val px = if (frame.isMirrored) srcW - pt.x else pt.x
            return Offset(offsetX + px * scale, offsetY + pt.y * scale)
        }

        val glowStroke = 10.dp.toPx()
        val lineStroke = 3.5.dp.toPx()
        val jointRadius = 5.5.dp.toPx()
        val jointCoreRadius = 2.4.dp.toPx()

        // Classic stick-man bones (arms, shoulders, torso, hips, legs)
        for ((startType, endType) in STICK_FIGURE_BONES) {
            val start = mapPoint(startType) ?: continue
            val end = mapPoint(endType) ?: continue
            drawLine(
                color = boneColor.copy(alpha = 0.34f),
                start = start,
                end = end,
                strokeWidth = glowStroke,
                cap = StrokeCap.Round
            )
            drawLine(
                color = Color.White,
                start = start,
                end = end,
                strokeWidth = lineStroke,
                cap = StrokeCap.Round
            )
        }

        // Center spine line (midpoint of shoulders -> midpoint of hips)
        val lShoulder = mapPoint(PoseLandmark.LEFT_SHOULDER)
        val rShoulder = mapPoint(PoseLandmark.RIGHT_SHOULDER)
        val lHip = mapPoint(PoseLandmark.LEFT_HIP)
        val rHip = mapPoint(PoseLandmark.RIGHT_HIP)
        val shoulderMid = if (lShoulder != null && rShoulder != null) {
            Offset((lShoulder.x + rShoulder.x) / 2f, (lShoulder.y + rShoulder.y) / 2f)
        } else {
            lShoulder ?: rShoulder
        }
        val hipMid = if (lHip != null && rHip != null) {
            Offset((lHip.x + rHip.x) / 2f, (lHip.y + rHip.y) / 2f)
        } else {
            lHip ?: rHip
        }
        if (shoulderMid != null && hipMid != null) {
            drawLine(
                color = boneColor.copy(alpha = 0.4f),
                start = shoulderMid,
                end = hipMid,
                strokeWidth = glowStroke,
                cap = StrokeCap.Round
            )
            drawLine(
                color = boneColor,
                start = shoulderMid,
                end = hipMid,
                strokeWidth = lineStroke,
                cap = StrokeCap.Round
            )
        }

        // Head circle + neck line
        val nose = mapPoint(PoseLandmark.NOSE)
        if (nose != null) {
            val lEar = mapPoint(PoseLandmark.LEFT_EAR)
            val rEar = mapPoint(PoseLandmark.RIGHT_EAR)
            val headRadius = when {
                lEar != null && rEar != null ->
                    (hypot(lEar.x - rEar.x, lEar.y - rEar.y) * 0.62f)
                shoulderMid != null ->
                    (hypot(nose.x - shoulderMid.x, nose.y - shoulderMid.y) * 0.48f)
                else -> 18.dp.toPx()
            }.coerceIn(14.dp.toPx(), 42.dp.toPx())

            if (shoulderMid != null) {
                drawLine(
                    color = boneColor.copy(alpha = 0.34f),
                    start = nose,
                    end = shoulderMid,
                    strokeWidth = glowStroke * 0.85f,
                    cap = StrokeCap.Round
                )
                drawLine(
                    color = Color.White,
                    start = nose,
                    end = shoulderMid,
                    strokeWidth = lineStroke,
                    cap = StrokeCap.Round
                )
            }

            drawCircle(
                color = boneColor.copy(alpha = 0.32f),
                radius = headRadius,
                center = nose,
                style = Stroke(width = glowStroke * 0.8f)
            )
            drawCircle(
                color = Color.White,
                radius = headRadius,
                center = nose,
                style = Stroke(width = lineStroke)
            )
        }

        // Joint dots
        for (jointType in STICK_FIGURE_JOINTS) {
            val pt = mapPoint(jointType) ?: continue
            drawCircle(
                color = boneColor,
                radius = jointRadius,
                center = pt
            )
            drawCircle(
                color = Color.White,
                radius = jointCoreRadius,
                center = pt
            )
        }
    }
}

@Composable
private fun ModeChip(
    label: String,
    icon: ImageVector,
    selected: Boolean,
    tag: String,
    onClick: () -> Unit
) {
    Surface(
        onClick = onClick,
        modifier = Modifier
            .height(48.dp)
            .testTag(tag),
        shape = RoundedCornerShape(16.dp),
        color = if (selected) DojoPurpleRoyal else DojoGlassCardFrost,
        contentColor = if (selected) Color.White else DojoInk,
        border = BorderStroke(1.dp, if (selected) DojoPurpleRoyal else DojoPurpleBorderGlow)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(imageVector = icon, contentDescription = null, modifier = Modifier.size(18.dp))
            Text(
                text = label,
                style = MaterialTheme.typography.labelLarge,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium
            )
        }
    }
}

@Composable
private fun CameraPreviewSurface(
    lifecycleOwner: androidx.lifecycle.LifecycleOwner,
    useFrontCamera: Boolean,
    analyzer: PushUpCameraAnalyzer,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val cameraExecutor = remember { Executors.newSingleThreadExecutor() }
    val previewView = remember {
        PreviewView(context).apply {
            scaleType = PreviewView.ScaleType.FILL_CENTER
        }
    }

    DisposableEffect(useFrontCamera, lifecycleOwner) {
        val providerFuture = ProcessCameraProvider.getInstance(context)
        val listener = Runnable {
            runCatching {
                val cameraProvider = providerFuture.get()
                val preview = Preview.Builder().build().also {
                    it.surfaceProvider = previewView.surfaceProvider
                }
                val imageAnalysis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                    .also {
                        it.setAnalyzer(cameraExecutor, analyzer)
                    }
                val selector = if (useFrontCamera) {
                    CameraSelector.DEFAULT_FRONT_CAMERA
                } else {
                    CameraSelector.DEFAULT_BACK_CAMERA
                }
                cameraProvider.unbindAll()
                cameraProvider.bindToLifecycle(lifecycleOwner, selector, preview, imageAnalysis)
            }
        }
        providerFuture.addListener(listener, ContextCompat.getMainExecutor(context))
        onDispose {
            runCatching {
                providerFuture.get().unbindAll()
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            cameraExecutor.shutdown()
        }
    }

    AndroidView(
        factory = { previewView },
        modifier = modifier
    )
}
