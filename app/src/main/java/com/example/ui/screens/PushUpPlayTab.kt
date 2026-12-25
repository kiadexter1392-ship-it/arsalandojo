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
import androidx.compose.material.icons.filled.AutoAwesome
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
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
import com.example.ui.theme.DojoRedSoft
import com.example.ui.viewmodel.AiCheckState
import com.example.ui.viewmodel.PushUpArenaViewModel
import com.example.util.JalaliCalendar
import com.example.util.PushUpCameraAnalyzer
import com.example.util.PushUpSensorCounter
import java.util.concurrent.Executors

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
    var capturedFramesCount by remember { mutableIntStateOf(0) }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasCameraPermission = granted
    }

    val isRunningRef = remember { mutableStateOf(isRunning) }
    isRunningRef.value = isRunning

    val cameraAnalyzer = remember {
        PushUpCameraAnalyzer(
            isActiveProvider = { isRunningRef.value },
            onRepCounted = {
                android.os.Handler(android.os.Looper.getMainLooper()).post {
                    viewModel.incrementRep()
                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                }
            },
            onStateChanged = { isDown, motion ->
                android.os.Handler(android.os.Looper.getMainLooper()).post {
                    viewModel.updateDetectionState(
                        isDown = isDown,
                        motion = motion,
                        hintFa = if (isDown) "پایین رفتن تشخیص داده شد" else "آماده تکرار بعدی"
                    )
                }
            }
        )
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

    DisposableEffect(isRunning, elapsedSeconds) {
        if (selectedMode == PushUpMode.CAMERA_AI) {
            capturedFramesCount = cameraAnalyzer.keyframeCount()
        }
        onDispose { }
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

        // Live detector surface (Camera / Sensor / Manual)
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
                                        .height(220.dp)
                                        .clip(RoundedCornerShape(18.dp))
                                        .background(Color.Black)
                                ) {
                                    CameraPreviewSurface(
                                        lifecycleOwner = lifecycleOwner,
                                        useFrontCamera = useFrontCamera,
                                        analyzer = cameraAnalyzer,
                                        modifier = Modifier.fillMaxSize()
                                    )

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
                                                        .background(if (isRunning) DojoGreen else DojoGold)
                                                )
                                                Text(
                                                    text = if (isRunning) "ضبط فعال • ${JalaliCalendar.faNum(capturedFramesCount)} فریم" else "دوربین آماده",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = Color.White
                                                )
                                            }
                                        }

                                        IconButton(
                                            onClick = { useFrontCamera = !useFrontCamera },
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

                                    // Bottom motion indicator
                                    Column(
                                        modifier = Modifier
                                            .align(Alignment.BottomCenter)
                                            .fillMaxWidth()
                                            .background(
                                                Brush.verticalGradient(
                                                    listOf(Color.Transparent, DojoInk.copy(alpha = 0.78f))
                                                )
                                            )
                                            .padding(horizontal = 12.dp, vertical = 10.dp),
                                        verticalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        Text(
                                            text = if (isRunning) sensorHintFa else "گوشی را طوری قرار دهید که کل حرکت شنا داخل کادر باشد",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = Color.White
                                        )
                                        LinearProgressIndicator(
                                            progress = { motionLevel },
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .height(6.dp)
                                                .clip(RoundedCornerShape(3.dp)),
                                            color = if (isPhaseDown) DojoGold else DojoPurpleOrchid,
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
                                    capturedFramesCount = cameraAnalyzer.keyframeCount()
                                } else {
                                    if (elapsedSeconds == 0 && selectedMode == PushUpMode.CAMERA_AI) {
                                        cameraAnalyzer.clearKeyframes()
                                        capturedFramesCount = 0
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
                                text = if (isRunning) "توقف" else "شروع مسابقه",
                                fontWeight = FontWeight.Bold
                            )
                        }

                        OutlinedButton(
                            onClick = {
                                cameraAnalyzer.clearKeyframes()
                                capturedFramesCount = 0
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

                    // Gemini AI Accuracy Verification button (in Camera mode)
                    if (selectedMode == PushUpMode.CAMERA_AI && hasCameraPermission) {
                        OutlinedButton(
                            onClick = {
                                val frames = cameraAnalyzer.snapshotKeyframes()
                                capturedFramesCount = frames.size
                                viewModel.verifyWithGemini(frames)
                            },
                            enabled = aiState !is AiCheckState.Analyzing && !isSaving,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .testTag("verify_with_gemini_btn"),
                            shape = RoundedCornerShape(14.dp),
                            border = BorderStroke(1.2.dp, DojoGoldDark)
                        ) {
                            if (aiState is AiCheckState.Analyzing) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(18.dp),
                                    strokeWidth = 2.dp,
                                    color = DojoGoldDark
                                )
                                Spacer(Modifier.width(8.dp))
                                Text("جمنای در حال تحلیل حرکت...", color = DojoInk)
                            } else {
                                Icon(
                                    imageVector = Icons.Default.AutoAwesome,
                                    contentDescription = null,
                                    tint = DojoGoldDark,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    text = "تایید و شمارش دقیق با جمنای (${JalaliCalendar.faNum(capturedFramesCount)} فریم)",
                                    color = DojoInk,
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                        }
                    }

                    // Save to monthly leaderboard / duel button
                    val repsToSave = (aiState as? AiCheckState.Verified)?.result?.verifiedReps ?: repCount
                    Button(
                        onClick = { viewModel.saveCurrentSession() },
                        enabled = repsToSave > 0 && !isSaving && aiState !is AiCheckState.Analyzing,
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

        // Gemini AI Feedback Card
        when (aiState) {
            is AiCheckState.Verified -> {
                item(key = "ai_verified_card") {
                    val res = aiState.result
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(20.dp),
                        color = DojoGreenSoft,
                        border = BorderStroke(1.dp, DojoGreen.copy(alpha = 0.45f))
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.AutoAwesome,
                                        contentDescription = null,
                                        tint = DojoGreen,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Text(
                                        text = "تایید شده توسط هوش مصنوعی جمنای",
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold,
                                        color = DojoInk
                                    )
                                }
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = DojoGreen
                                ) {
                                    Text(
                                        text = "فرم ${JalaliCalendar.faNum(res.formScore)}/۱۰۰",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = Color.White,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                    )
                                }
                            }
                            Text(
                                text = "تعداد شمارش‌شده توسط جمنای: ${JalaliCalendar.faNum(res.verifiedReps)} شنا",
                                style = MaterialTheme.typography.bodyMedium,
                                fontWeight = FontWeight.Bold,
                                color = DojoInk
                            )
                            Text(text = "• عمق حرکت: ${res.depthNoteFa}", style = MaterialTheme.typography.bodySmall, color = DojoInk)
                            Text(text = "• راستای بدن: ${res.postureNoteFa}", style = MaterialTheme.typography.bodySmall, color = DojoInk)
                            Text(text = res.summaryFa, style = MaterialTheme.typography.bodySmall, color = DojoMuted)
                        }
                    }
                }
            }
            is AiCheckState.Error -> {
                item(key = "ai_error_card") {
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(18.dp),
                        color = DojoRedSoft,
                        border = BorderStroke(1.dp, DojoRed.copy(alpha = 0.45f))
                    ) {
                        Text(
                            text = aiState.message,
                            style = MaterialTheme.typography.bodySmall,
                            color = DojoRed,
                            modifier = Modifier.padding(14.dp)
                        )
                    }
                }
            }
            else -> Unit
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
                                            text = "AI ${JalaliCalendar.faNum(session.formScore)}",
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
    val previewView = remember { PreviewView(context) }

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
