package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.MonthlyLeaderboardEntryDoc
import com.example.data.formatMonthKeyFa
import com.example.ui.theme.DojoGlassCardFrost
import com.example.ui.theme.DojoGold
import com.example.ui.theme.DojoGoldDark
import com.example.ui.theme.DojoGoldLight
import com.example.ui.theme.DojoGreen
import com.example.ui.theme.DojoGreenSoft
import com.example.ui.theme.DojoInk
import com.example.ui.theme.DojoMuted
import com.example.ui.theme.DojoPurpleBorderGlow
import com.example.ui.theme.DojoPurpleImperial
import com.example.ui.theme.DojoPurpleOrchid
import com.example.ui.theme.DojoPurpleRoyal
import com.example.util.JalaliCalendar

@Composable
internal fun PushUpLeaderboardTab(
    monthKey: String,
    entries: List<MonthlyLeaderboardEntryDoc>,
    currentUserId: String
) {
    val myIndex = entries.indexOfFirst { it.userId == currentUserId }
    val myEntry = entries.getOrNull(myIndex)

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Month Banner
        item(key = "lb_banner") {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                color = DojoPurpleImperial
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(
                            Brush.horizontalGradient(
                                listOf(DojoPurpleImperial, DojoPurpleRoyal, DojoPurpleOrchid.copy(alpha = 0.85f))
                            )
                        )
                        .padding(16.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = "لیدربرد ماهانه ${formatMonthKeyFa(monthKey)}",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.ExtraBold,
                                color = Color.White
                            )
                            Text(
                                text = "مجموع شناهای ثبت‌شده در این ماه • ${JalaliCalendar.faNum(entries.size)} ورزشکار",
                                style = MaterialTheme.typography.bodySmall,
                                color = Color.White.copy(alpha = 0.86f)
                            )
                        }
                        Icon(
                            imageVector = Icons.Default.EmojiEvents,
                            contentDescription = null,
                            tint = DojoGoldLight,
                            modifier = Modifier.size(36.dp)
                        )
                    }
                }
            }
        }

        // My standing card
        item(key = "my_rank_card") {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(20.dp),
                color = DojoGlassCardFrost,
                border = BorderStroke(1.2.dp, DojoGoldDark.copy(alpha = 0.65f))
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = if (myEntry != null) "رتبه فعلی شما: #${JalaliCalendar.faNum(myIndex + 1)}" else "هنوز وارد جدول این ماه نشده‌اید",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                            color = DojoInk
                        )
                        Text(
                            text = if (myEntry != null) {
                                "بهترین ست: ${JalaliCalendar.faNum(myEntry.bestSetReps)} • تایید AI: ${JalaliCalendar.faNum(myEntry.aiVerifiedReps)}"
                            } else {
                                "یک ست شنا ثبت کنید تا نام شما در رتبه ماهانه قرار گیرد"
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = DojoMuted
                        )
                    }
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = DojoGold.copy(alpha = 0.22f)
                    ) {
                        Text(
                            text = "${JalaliCalendar.faNum(myEntry?.totalReps ?: 0L)} شنا",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.ExtraBold,
                            color = DojoGoldDark,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                        )
                    }
                }
            }
        }

        // Top 3 Podium
        if (entries.isNotEmpty()) {
            item(key = "podium") {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.Bottom
                ) {
                    val second = entries.getOrNull(1)
                    val first = entries.first()
                    val third = entries.getOrNull(2)

                    PodiumSlot(
                        rank = 2,
                        entry = second,
                        barHeightDp = 76,
                        badgeColor = Color(0xFF94A3B8),
                        modifier = Modifier.weight(1f)
                    )
                    PodiumSlot(
                        rank = 1,
                        entry = first,
                        barHeightDp = 104,
                        badgeColor = DojoGold,
                        modifier = Modifier.weight(1f)
                    )
                    PodiumSlot(
                        rank = 3,
                        entry = third,
                        barHeightDp = 62,
                        badgeColor = Color(0xFFB45309),
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        if (entries.isEmpty()) {
            item(key = "lb_empty") {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(20.dp),
                    color = DojoGlassCardFrost,
                    border = BorderStroke(1.dp, DojoPurpleBorderGlow)
                ) {
                    Text(
                        text = "هنوز هیچ رکوردی در این ماه ثبت نشده است.\nنفر اول جدول باشید!",
                        style = MaterialTheme.typography.bodyMedium,
                        color = DojoMuted,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(24.dp)
                    )
                }
            }
        } else {
            itemsIndexed(entries, key = { _, item -> item.userId }) { index, entry ->
                val isMe = entry.userId == currentUserId
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    color = if (isMe) DojoPurpleRoyal.copy(alpha = 0.12f) else DojoGlassCardFrost,
                    border = BorderStroke(
                        width = if (isMe) 1.5.dp else 1.dp,
                        color = if (isMe) DojoPurpleRoyal else DojoPurpleBorderGlow.copy(alpha = 0.55f)
                    )
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .clip(CircleShape)
                                .background(
                                    when (index) {
                                        0 -> DojoGold
                                        1 -> Color(0xFF94A3B8)
                                        2 -> Color(0xFFB45309)
                                        else -> DojoPurpleRoyal.copy(alpha = 0.16f)
                                    }
                                ),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = JalaliCalendar.faNum(index + 1),
                                fontWeight = FontWeight.ExtraBold,
                                color = if (index < 3) Color.White else DojoPurpleImperial,
                                fontSize = 15.sp
                            )
                        }

                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    text = if (isMe) "${entry.displayName} (شما)" else entry.displayName,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = DojoInk,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                if (entry.aiVerifiedSessions > 0L) {
                                    Surface(
                                        shape = RoundedCornerShape(8.dp),
                                        color = DojoGreenSoft
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(3.dp)
                                        ) {
                                            Icon(
                                                imageVector = Icons.Default.AutoAwesome,
                                                contentDescription = null,
                                                tint = DojoGreen,
                                                modifier = Modifier.size(12.dp)
                                            )
                                            Text(
                                                text = "AI",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = DojoGreen,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                    }
                                }
                            }
                            Text(
                                text = "${JalaliCalendar.faNum(entry.sessionsCount)} ست • بهترین ست: ${JalaliCalendar.faNum(entry.bestSetReps)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = DojoMuted
                            )
                        }

                        Column(horizontalAlignment = Alignment.End) {
                            Text(
                                text = JalaliCalendar.faNum(entry.totalReps),
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.ExtraBold,
                                color = DojoPurpleImperial
                            )
                            Text(
                                text = "شنا",
                                style = MaterialTheme.typography.labelSmall,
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
private fun PodiumSlot(
    rank: Int,
    entry: MonthlyLeaderboardEntryDoc?,
    barHeightDp: Int,
    badgeColor: Color,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Text(
            text = entry?.displayName ?: "—",
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Bold,
            color = DojoInk,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center
        )
        Text(
            text = if (entry != null) "${JalaliCalendar.faNum(entry.totalReps)} شنا" else "خالی",
            style = MaterialTheme.typography.labelSmall,
            color = DojoMuted
        )
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .height(barHeightDp.dp),
            shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomStart = 8.dp, bottomEnd = 8.dp),
            color = badgeColor.copy(alpha = if (entry != null) 0.88f else 0.25f)
        ) {
            Box(contentAlignment = Alignment.Center) {
                Text(
                    text = "#${JalaliCalendar.faNum(rank)}",
                    fontSize = 20.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = Color.White
                )
            }
        }
    }
}
