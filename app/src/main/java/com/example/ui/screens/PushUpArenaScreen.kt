package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.FitnessCenter
import androidx.compose.material.icons.filled.SportsMma
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.R
import com.example.ui.theme.DojoGlassCardFrost
import com.example.ui.theme.DojoInk
import com.example.ui.theme.DojoMuted
import com.example.ui.theme.DojoPurpleBorderGlow
import com.example.ui.theme.DojoPurpleRoyal
import com.example.ui.viewmodel.ArenaTab
import com.example.ui.viewmodel.PushUpArenaViewModel

@Composable
fun PushUpArenaScreen(
    viewModel: PushUpArenaViewModel,
    onBack: () -> Unit
) {
    val selectedTab by viewModel.selectedTab.collectAsStateWithLifecycle()
    val selectedMode by viewModel.selectedMode.collectAsStateWithLifecycle()
    val targetSeconds by viewModel.targetSeconds.collectAsStateWithLifecycle()
    val isRunning by viewModel.isRunning.collectAsStateWithLifecycle()
    val elapsedSeconds by viewModel.elapsedSeconds.collectAsStateWithLifecycle()
    val repCount by viewModel.repCount.collectAsStateWithLifecycle()
    val isPhaseDown by viewModel.isPhaseDown.collectAsStateWithLifecycle()
    val motionLevel by viewModel.motionLevel.collectAsStateWithLifecycle()
    val sensorHintFa by viewModel.sensorHintFa.collectAsStateWithLifecycle()
    val aiState by viewModel.aiState.collectAsStateWithLifecycle()
    val isSaving by viewModel.isSaving.collectAsStateWithLifecycle()
    val activeDuelId by viewModel.activeDuelId.collectAsStateWithLifecycle()
    val userSessions by viewModel.userSessions.collectAsStateWithLifecycle()
    val leaderboard by viewModel.monthlyLeaderboard.collectAsStateWithLifecycle()
    val openDuels by viewModel.openDuels.collectAsStateWithLifecycle()
    val myDuels by viewModel.myDuels.collectAsStateWithLifecycle()

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
        Box(modifier = Modifier.fillMaxSize()) {
            LuxuryPurpleAmbientBackdrop(modifier = Modifier.fillMaxSize())

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .windowInsetsPadding(WindowInsets.safeDrawing),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .widthIn(max = 680.dp)
                ) {
                    // Header
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        IconButton(
                            onClick = {
                                viewModel.stopSet()
                                onBack()
                            },
                            modifier = Modifier.testTag("arena_back_btn")
                        ) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                                contentDescription = stringResource(R.string.progress_back_desc),
                                tint = DojoInk
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.arena_title),
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.ExtraBold,
                                color = DojoInk
                            )
                            Text(
                                text = stringResource(R.string.arena_subtitle),
                                style = MaterialTheme.typography.bodySmall,
                                color = DojoMuted
                            )
                        }
                    }

                    // Segmented Tabs
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        ArenaTabButton(
                            label = ArenaTab.PLAY.labelFa,
                            icon = Icons.Default.FitnessCenter,
                            selected = selectedTab == ArenaTab.PLAY,
                            tag = "arena_tab_play",
                            onClick = { viewModel.selectTab(ArenaTab.PLAY) },
                            modifier = Modifier.weight(1f)
                        )
                        ArenaTabButton(
                            label = ArenaTab.LEADERBOARD.labelFa,
                            icon = Icons.Default.EmojiEvents,
                            selected = selectedTab == ArenaTab.LEADERBOARD,
                            tag = "arena_tab_leaderboard",
                            onClick = { viewModel.selectTab(ArenaTab.LEADERBOARD) },
                            modifier = Modifier.weight(1f)
                        )
                        ArenaTabButton(
                            label = ArenaTab.DUELS.labelFa,
                            icon = Icons.Default.SportsMma,
                            selected = selectedTab == ArenaTab.DUELS,
                            tag = "arena_tab_duels",
                            onClick = { viewModel.selectTab(ArenaTab.DUELS) },
                            modifier = Modifier.weight(1f)
                        )
                    }

                    // Tab content
                    when (selectedTab) {
                        ArenaTab.PLAY -> PushUpPlayTab(
                            viewModel = viewModel,
                            selectedMode = selectedMode,
                            targetSeconds = targetSeconds,
                            isRunning = isRunning,
                            elapsedSeconds = elapsedSeconds,
                            repCount = repCount,
                            isPhaseDown = isPhaseDown,
                            motionLevel = motionLevel,
                            sensorHintFa = sensorHintFa,
                            aiState = aiState,
                            isSaving = isSaving,
                            activeDuelId = activeDuelId,
                            recentSessions = userSessions
                        )
                        ArenaTab.LEADERBOARD -> PushUpLeaderboardTab(
                            monthKey = viewModel.monthKey,
                            entries = leaderboard,
                            currentUserId = viewModel.currentUserId
                        )
                        ArenaTab.DUELS -> PushUpDuelsTab(
                            viewModel = viewModel,
                            currentUserId = viewModel.currentUserId,
                            myDuels = myDuels,
                            openDuels = openDuels,
                            isSaving = isSaving
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ArenaTabButton(
    label: String,
    icon: ImageVector,
    selected: Boolean,
    tag: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        onClick = onClick,
        modifier = modifier
            .height(48.dp)
            .testTag(tag),
        shape = RoundedCornerShape(14.dp),
        color = if (selected) DojoPurpleRoyal else DojoGlassCardFrost,
        contentColor = if (selected) Color.White else DojoInk,
        border = BorderStroke(1.dp, if (selected) DojoPurpleRoyal else DojoPurpleBorderGlow)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center
        ) {
            Icon(imageVector = icon, contentDescription = null, modifier = Modifier.size(16.dp))
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                maxLines = 1,
                modifier = Modifier.padding(start = 5.dp)
            )
        }
    }
}
