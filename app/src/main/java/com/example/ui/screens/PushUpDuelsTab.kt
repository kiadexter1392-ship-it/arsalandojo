package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.SportsMma
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.DuelStatus
import com.example.data.PushUpDuelDoc
import com.example.ui.theme.DojoGlassCardFrost
import com.example.ui.theme.DojoGold
import com.example.ui.theme.DojoGoldDark
import com.example.ui.theme.DojoGreen
import com.example.ui.theme.DojoGreenSoft
import com.example.ui.theme.DojoInk
import com.example.ui.theme.DojoMuted
import com.example.ui.theme.DojoPurpleBorderGlow
import com.example.ui.theme.DojoPurpleImperial
import com.example.ui.theme.DojoPurpleRoyal
import com.example.ui.theme.DojoRed
import com.example.ui.theme.DojoRedSoft
import com.example.ui.viewmodel.PushUpArenaViewModel
import com.example.util.JalaliCalendar

@Composable
internal fun PushUpDuelsTab(
    viewModel: PushUpArenaViewModel,
    currentUserId: String,
    myDuels: List<PushUpDuelDoc>,
    openDuels: List<PushUpDuelDoc>,
    isSaving: Boolean
) {
    var newDuelSeconds by remember { mutableIntStateOf(60) }
    val joinableDuels = openDuels.filter { it.creatorId != currentUserId }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Create new 1v1 duel card
        item(key = "create_duel_card") {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                color = DojoGlassCardFrost,
                border = BorderStroke(1.2.dp, DojoPurpleBorderGlow)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.SportsMma,
                            contentDescription = null,
                            tint = DojoPurpleRoyal,
                            modifier = Modifier.size(24.dp)
                        )
                        Column {
                            Text(
                                text = "ساخت دوئل ۱ به ۱ جدید",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = DojoInk
                            )
                            Text(
                                text = "زمان مسابقه را انتخاب کنید و منتظر قبول حریف بمانید",
                                style = MaterialTheme.typography.bodySmall,
                                color = DojoMuted
                            )
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        listOf(30 to "۳۰ ثانیه", 60 to "۶۰ ثانیه", 120 to "۲ دقیقه").forEach { (sec, label) ->
                            val selected = newDuelSeconds == sec
                            Surface(
                                onClick = { newDuelSeconds = sec },
                                modifier = Modifier
                                    .weight(1f)
                                    .height(48.dp)
                                    .testTag("duel_duration_$sec"),
                                shape = RoundedCornerShape(14.dp),
                                color = if (selected) DojoPurpleRoyal else Color.White.copy(alpha = 0.7f),
                                contentColor = if (selected) Color.White else DojoInk,
                                border = BorderStroke(1.dp, if (selected) DojoPurpleRoyal else DojoPurpleBorderGlow)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Text(
                                        text = label,
                                        style = MaterialTheme.typography.labelLarge,
                                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium
                                    )
                                }
                            }
                        }
                    }

                    Button(
                        onClick = { viewModel.createDuel(newDuelSeconds) },
                        enabled = !isSaving,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                            .testTag("create_duel_btn"),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = DojoPurpleRoyal,
                            contentColor = Color.White
                        )
                    ) {
                        Icon(
                            imageVector = Icons.Default.Add,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text("انتشار چالش دوئل ${JalaliCalendar.faNum(newDuelSeconds)} ثانیه", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }

        // My duels section
        item(key = "my_duels_header") {
            Text(
                text = "دوئل‌های من (${JalaliCalendar.faNum(myDuels.size)})",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = DojoInk
            )
        }

        if (myDuels.isEmpty()) {
            item(key = "my_duels_empty") {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    color = DojoGlassCardFrost,
                    border = BorderStroke(1.dp, DojoPurpleBorderGlow.copy(alpha = 0.5f))
                ) {
                    Text(
                        text = "هنوز در دوئلی شرکت نکرده‌اید. یک چالش بسازید یا یکی از چالش‌های باز پایین را قبول کنید!",
                        style = MaterialTheme.typography.bodySmall,
                        color = DojoMuted,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(18.dp)
                    )
                }
            }
        } else {
            items(myDuels, key = { "my_${it.id}" }) { duel ->
                MyDuelCard(
                    duel = duel,
                    currentUserId = currentUserId,
                    onStartPlay = { viewModel.startDuelAttempt(duel) },
                    onCancel = { viewModel.cancelDuel(duel) }
                )
            }
        }

        // Open challenges from other athletes
        item(key = "open_duels_header") {
            Text(
                text = "چالش‌های باز باشگاه (${JalaliCalendar.faNum(joinableDuels.size)})",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = DojoInk,
                modifier = Modifier.padding(top = 6.dp)
            )
        }

        if (joinableDuels.isEmpty()) {
            item(key = "open_duels_empty") {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    color = DojoGlassCardFrost,
                    border = BorderStroke(1.dp, DojoPurpleBorderGlow.copy(alpha = 0.5f))
                ) {
                    Text(
                        text = "فعلاً چالش بازی از دیگر ورزشکاران وجود ندارد. اولین چالش را شما بسازید!",
                        style = MaterialTheme.typography.bodySmall,
                        color = DojoMuted,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(18.dp)
                    )
                }
            }
        } else {
            items(joinableDuels, key = { "open_${it.id}" }) { duel ->
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    color = DojoGlassCardFrost,
                    border = BorderStroke(1.dp, DojoGoldDark.copy(alpha = 0.5f))
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                text = "چالش از ${duel.creatorName}",
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                color = DojoInk
                            )
                            Text(
                                text = "مدت: ${JalaliCalendar.faNum(duel.targetSeconds)} ثانیه" +
                                    if (duel.creatorSubmitted) " • حریف رکورد ثبت کرده" else " • آماده شروع",
                                style = MaterialTheme.typography.bodySmall,
                                color = DojoMuted
                            )
                        }
                        Button(
                            onClick = { viewModel.joinDuel(duel) },
                            enabled = !isSaving,
                            modifier = Modifier
                                .height(48.dp)
                                .testTag("join_duel_${duel.id}"),
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = DojoGoldDark,
                                contentColor = Color.White
                            )
                        ) {
                            Text("قبول دوئل", fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MyDuelCard(
    duel: PushUpDuelDoc,
    currentUserId: String,
    onStartPlay: () -> Unit,
    onCancel: () -> Unit
) {
    val status = duel.resolvedStatus()
    val isCreator = duel.creatorId == currentUserId
    val userSubmitted = duel.hasUserSubmitted(currentUserId)
    val won = status == DuelStatus.COMPLETED && duel.winnerId == currentUserId
    val draw = status == DuelStatus.COMPLETED && duel.winnerId == "DRAW"

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        color = when {
            won -> DojoGreenSoft
            draw -> DojoGold.copy(alpha = 0.14f)
            status == DuelStatus.COMPLETED -> DojoRedSoft
            else -> DojoGlassCardFrost
        },
        border = BorderStroke(
            1.2.dp,
            when {
                won -> DojoGreen.copy(alpha = 0.55f)
                draw -> DojoGoldDark.copy(alpha = 0.55f)
                status == DuelStatus.COMPLETED -> DojoRed.copy(alpha = 0.45f)
                else -> DojoPurpleBorderGlow
            }
        )
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = when (status) {
                        DuelStatus.OPEN -> DojoGold.copy(alpha = 0.25f)
                        DuelStatus.ACTIVE -> DojoPurpleRoyal.copy(alpha = 0.16f)
                        DuelStatus.COMPLETED -> if (won) DojoGreen else if (draw) DojoGoldDark else DojoRed
                        DuelStatus.CANCELLED -> DojoMuted.copy(alpha = 0.2f)
                    }
                ) {
                    Text(
                        text = when {
                            won -> "برنده شدید!"
                            draw -> "مساوی"
                            status == DuelStatus.COMPLETED -> "باختید"
                            else -> status.labelFa
                        },
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = if (status == DuelStatus.COMPLETED) Color.White else DojoInk,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }

                Text(
                    text = "${JalaliCalendar.faNum(duel.targetSeconds)} ثانیه",
                    style = MaterialTheme.typography.labelMedium,
                    color = DojoMuted,
                    fontWeight = FontWeight.SemiBold
                )
            }

            // Head-to-head scoreboard
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                DuelPlayerColumn(
                    name = duel.creatorName,
                    reps = duel.creatorReps,
                    submitted = duel.creatorSubmitted,
                    verified = duel.creatorVerified,
                    isWinner = status == DuelStatus.COMPLETED && duel.winnerId == duel.creatorId,
                    modifier = Modifier.weight(1f)
                )
                Text(
                    text = "VS",
                    fontSize = 15.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = DojoPurpleRoyal,
                    modifier = Modifier.padding(horizontal = 8.dp)
                )
                DuelPlayerColumn(
                    name = duel.opponentName.ifBlank { "در انتظار..." },
                    reps = duel.opponentReps,
                    submitted = duel.opponentSubmitted,
                    verified = duel.opponentVerified,
                    isWinner = status == DuelStatus.COMPLETED && duel.winnerId == duel.opponentId,
                    modifier = Modifier.weight(1f)
                )
            }

            // Actions
            if ((status == DuelStatus.OPEN || status == DuelStatus.ACTIVE) && !userSubmitted) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Button(
                        onClick = onStartPlay,
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                            .testTag("play_duel_${duel.id}"),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = DojoPurpleRoyal,
                            contentColor = Color.White
                        )
                    ) {
                        Icon(
                            imageVector = Icons.Default.PlayArrow,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(Modifier.width(4.dp))
                        Text("شروع ثبت رکورد", fontWeight = FontWeight.Bold)
                    }
                    if (status == DuelStatus.OPEN && isCreator) {
                        OutlinedButton(
                            onClick = onCancel,
                            modifier = Modifier
                                .height(48.dp)
                                .testTag("cancel_duel_${duel.id}"),
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, DojoRed.copy(alpha = 0.55f))
                        ) {
                            Text("لغو", color = DojoRed)
                        }
                    }
                }
            } else if (status == DuelStatus.OPEN && isCreator) {
                OutlinedButton(
                    onClick = onCancel,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("cancel_duel_${duel.id}"),
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, DojoRed.copy(alpha = 0.55f))
                ) {
                    Text("لغو چالش در انتظار", color = DojoRed)
                }
            } else if (status == DuelStatus.ACTIVE && userSubmitted) {
                Text(
                    text = "رکورد شما ثبت شده • در انتظار تکمیل توسط حریف",
                    style = MaterialTheme.typography.bodySmall,
                    color = DojoMuted,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }
    }
}

@Composable
private fun DuelPlayerColumn(
    name: String,
    reps: Long,
    submitted: Boolean,
    verified: Boolean,
    isWinner: Boolean,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp)
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            if (isWinner) {
                Icon(
                    imageVector = Icons.Default.EmojiEvents,
                    contentDescription = "برنده",
                    tint = DojoGoldDark,
                    modifier = Modifier.size(16.dp)
                )
            }
            Text(
                text = name,
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.Bold,
                color = DojoInk,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        Text(
            text = if (submitted) JalaliCalendar.faNum(reps) else "—",
            fontSize = 26.sp,
            fontWeight = FontWeight.ExtraBold,
            color = DojoPurpleImperial
        )
        if (submitted && verified) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(3.dp)
            ) {
                Icon(
                    imageVector = Icons.Default.AutoAwesome,
                    contentDescription = null,
                    tint = DojoGreen,
                    modifier = Modifier.size(12.dp)
                )
                Text("تایید AI", style = MaterialTheme.typography.labelSmall, color = DojoGreen)
            }
        } else {
            Text(
                text = if (submitted) "ثبت شد" else "در انتظار",
                style = MaterialTheme.typography.labelSmall,
                color = DojoMuted
            )
        }
    }
}
