package com.example.data

import androidx.annotation.Keep
import com.example.util.JalaliCalendar
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentId
import com.google.firebase.firestore.IgnoreExtraProperties
import com.google.firebase.firestore.ServerTimestamp
import java.util.Locale

enum class PushUpMode(val raw: String, val labelFa: String, val shortFa: String) {
    CAMERA_AI("CAMERA_AI", "دوربین + هوش مصنوعی جمنای", "دوربین AI"),
    SENSOR("SENSOR", "سنسور زیر سینه", "سنسور"),
    MANUAL("MANUAL", "شمارش لمسی", "لمسی");

    companion object {
        fun fromRaw(raw: String?): PushUpMode =
            entries.firstOrNull { it.raw == raw } ?: MANUAL
    }
}

enum class DuelStatus(val raw: String, val labelFa: String) {
    OPEN("OPEN", "در انتظار حریف"),
    ACTIVE("ACTIVE", "در حال رقابت"),
    COMPLETED("COMPLETED", "پایان یافته"),
    CANCELLED("CANCELLED", "لغو شده");

    companion object {
        fun fromRaw(raw: String?): DuelStatus =
            entries.firstOrNull { it.raw == raw } ?: OPEN
    }
}

fun currentJalaliMonthKey(): String {
    val j = JalaliCalendar.todayJalali()
    return String.format(Locale.US, "%04d-%02d", j.jy, j.jm)
}

fun formatMonthKeyFa(monthKey: String): String {
    val parts = monthKey.split("-")
    val jy = parts.getOrNull(0)?.toIntOrNull()
    val jm = parts.getOrNull(1)?.toIntOrNull()
    if (jy == null || jm == null || jm !in 1..12) return JalaliCalendar.faNum(monthKey)
    return "${JalaliCalendar.MONTHS[jm - 1]} ${JalaliCalendar.faNum(jy)}"
}

@Keep
@IgnoreExtraProperties
data class PushUpSessionDoc(
    @DocumentId val id: String = "",
    val userId: String = "",
    val monthKey: String = "",
    val reps: Long = 0L,
    val rawReps: Long = 0L,
    val aiVerified: Boolean = false,
    val mode: String = PushUpMode.MANUAL.raw,
    val durationSeconds: Long = 0L,
    val formScore: Long = 0L,
    val feedbackFa: String = "",
    val duelId: String = "",
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun resolvedMode(): PushUpMode = PushUpMode.fromRaw(mode)
}

@Keep
@IgnoreExtraProperties
data class MonthlyLeaderboardEntryDoc(
    @DocumentId val id: String = "",
    val userId: String = "",
    val displayName: String = "",
    val monthKey: String = "",
    val totalReps: Long = 0L,
    val bestSetReps: Long = 0L,
    val sessionsCount: Long = 0L,
    val aiVerifiedReps: Long = 0L,
    val aiVerifiedSessions: Long = 0L,
    val bestFormScore: Long = 0L,
    val lastMode: String = PushUpMode.MANUAL.raw,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun resolvedMode(): PushUpMode = PushUpMode.fromRaw(lastMode)
}

@Keep
@IgnoreExtraProperties
data class PushUpDuelDoc(
    @DocumentId val id: String = "",
    val monthKey: String = "",
    val status: String = DuelStatus.OPEN.raw,
    val targetSeconds: Long = 60L,
    val creatorId: String = "",
    val creatorName: String = "",
    val creatorReps: Long = 0L,
    val creatorVerified: Boolean = false,
    val creatorFormScore: Long = 0L,
    val creatorSubmitted: Boolean = false,
    val opponentId: String = "",
    val opponentName: String = "",
    val opponentReps: Long = 0L,
    val opponentVerified: Boolean = false,
    val opponentFormScore: Long = 0L,
    val opponentSubmitted: Boolean = false,
    val winnerId: String = "",
    val memberUids: List<String> = emptyList(),
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun resolvedStatus(): DuelStatus = DuelStatus.fromRaw(status)

    fun isParticipant(uid: String): Boolean = uid == creatorId || uid == opponentId

    fun hasUserSubmitted(uid: String): Boolean = when (uid) {
        creatorId -> creatorSubmitted
        opponentId -> opponentSubmitted
        else -> false
    }

    fun opponentDisplayNameFor(uid: String): String = when {
        uid == creatorId && opponentName.isNotBlank() -> opponentName
        uid == opponentId && creatorName.isNotBlank() -> creatorName
        else -> "در انتظار حریف"
    }
}

data class RecordPushUpSessionRequest(
    val reps: Int,
    val rawReps: Int,
    val aiVerified: Boolean,
    val mode: PushUpMode,
    val durationSeconds: Int,
    val formScore: Int,
    val feedbackFa: String,
    val displayName: String,
    val duelId: String = ""
)

data class PushUpAiVerificationResult(
    val verifiedReps: Int,
    val formScore: Int,
    val depthNoteFa: String,
    val postureNoteFa: String,
    val summaryFa: String,
    val confidence: String,
    val modelUsed: String
)
