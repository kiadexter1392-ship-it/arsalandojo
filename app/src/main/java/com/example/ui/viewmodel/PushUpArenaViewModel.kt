package com.example.ui.viewmodel

import android.graphics.Bitmap
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.DuelStatus
import com.example.data.MonthlyLeaderboardEntryDoc
import com.example.data.PushUpAiAnalyzer
import com.example.data.PushUpAiVerificationResult
import com.example.data.PushUpDuelDoc
import com.example.data.PushUpMode
import com.example.data.PushUpRepository
import com.example.data.PushUpSessionDoc
import com.example.data.RecordPushUpSessionRequest
import com.example.data.currentJalaliMonthKey
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

private const val TAG = "PushUpArenaVM"

sealed interface AiCheckState {
    data object Idle : AiCheckState
    data object Analyzing : AiCheckState
    data class Verified(val result: PushUpAiVerificationResult) : AiCheckState
    data class Error(val message: String) : AiCheckState
}

enum class ArenaTab(val labelFa: String) {
    PLAY("بازی و شمارش"),
    LEADERBOARD("لیدربرد ماهانه"),
    DUELS("دوئل ۱ به ۱")
}

class PushUpArenaViewModel(
    private val repository: PushUpRepository,
    private val aiAnalyzer: PushUpAiAnalyzer,
    val currentUserId: String,
    val currentUserDisplayName: String,
    val monthKey: String = currentJalaliMonthKey()
) : ViewModel() {

    private val _selectedTab = MutableStateFlow(ArenaTab.PLAY)
    val selectedTab: StateFlow<ArenaTab> = _selectedTab.asStateFlow()

    private val _selectedMode = MutableStateFlow(PushUpMode.CAMERA_AI)
    val selectedMode: StateFlow<PushUpMode> = _selectedMode.asStateFlow()

    // 0 = free mode, 30 / 60 / 120 seconds
    private val _targetSeconds = MutableStateFlow(60)
    val targetSeconds: StateFlow<Int> = _targetSeconds.asStateFlow()

    private val _isRunning = MutableStateFlow(false)
    val isRunning: StateFlow<Boolean> = _isRunning.asStateFlow()

    private val _elapsedSeconds = MutableStateFlow(0)
    val elapsedSeconds: StateFlow<Int> = _elapsedSeconds.asStateFlow()

    private val _repCount = MutableStateFlow(0)
    val repCount: StateFlow<Int> = _repCount.asStateFlow()

    private val _isPhaseDown = MutableStateFlow(false)
    val isPhaseDown: StateFlow<Boolean> = _isPhaseDown.asStateFlow()

    private val _motionLevel = MutableStateFlow(0f)
    val motionLevel: StateFlow<Float> = _motionLevel.asStateFlow()

    private val _sensorHintFa = MutableStateFlow("آماده شروع")
    val sensorHintFa: StateFlow<String> = _sensorHintFa.asStateFlow()

    private val _aiState = MutableStateFlow<AiCheckState>(AiCheckState.Idle)
    val aiState: StateFlow<AiCheckState> = _aiState.asStateFlow()

    private val _isSaving = MutableStateFlow(false)
    val isSaving: StateFlow<Boolean> = _isSaving.asStateFlow()

    private val _activeDuelId = MutableStateFlow<String?>(null)
    val activeDuelId: StateFlow<String?> = _activeDuelId.asStateFlow()

    private val _infoEvents = MutableSharedFlow<String>(extraBufferCapacity = 1)
    val infoEvents = _infoEvents.asSharedFlow()

    private val _errorEvents = MutableSharedFlow<String>(extraBufferCapacity = 1)
    val errorEvents = _errorEvents.asSharedFlow()

    private var timerJob: Job? = null

    val userSessions: StateFlow<List<PushUpSessionDoc>> =
        repository.observeUserSessions(currentUserId)
            .catch { error ->
                Log.e(TAG, "Failed to observe push-up sessions", error)
                _errorEvents.tryEmit("خطا در دریافت سوابق شنا از سرور.")
                emit(emptyList())
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val monthlyLeaderboard: StateFlow<List<MonthlyLeaderboardEntryDoc>> =
        repository.observeMonthlyLeaderboard(monthKey)
            .catch { error ->
                Log.e(TAG, "Failed to observe monthly leaderboard", error)
                _errorEvents.tryEmit("خطا در دریافت لیدربرد ماهانه.")
                emit(emptyList())
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val openDuels: StateFlow<List<PushUpDuelDoc>> =
        repository.observeOpenDuels()
            .catch { error ->
                Log.e(TAG, "Failed to observe open duels", error)
                _errorEvents.tryEmit("خطا در دریافت چالش‌های دوئل.")
                emit(emptyList())
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val myDuels: StateFlow<List<PushUpDuelDoc>> =
        repository.observeMyDuels(currentUserId)
            .catch { error ->
                Log.e(TAG, "Failed to observe my duels", error)
                _errorEvents.tryEmit("خطا در دریافت دوئل‌های شما.")
                emit(emptyList())
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    fun selectTab(tab: ArenaTab) {
        _selectedTab.value = tab
    }

    fun selectMode(mode: PushUpMode) {
        if (_isRunning.value) return
        _selectedMode.value = mode
        _aiState.value = AiCheckState.Idle
    }

    fun selectTargetSeconds(seconds: Int) {
        if (_isRunning.value || _activeDuelId.value != null) return
        _targetSeconds.value = seconds
        _elapsedSeconds.value = 0
    }

    fun startSet() {
        if (_isRunning.value) return
        _aiState.value = AiCheckState.Idle
        _isRunning.value = true
        timerJob?.cancel()
        timerJob = viewModelScope.launch {
            while (_isRunning.value) {
                delay(1000L)
                val next = _elapsedSeconds.value + 1
                _elapsedSeconds.value = next
                val target = _targetSeconds.value
                if (target > 0 && next >= target) {
                    stopSet()
                    _infoEvents.tryEmit("زمان تمام شد! می‌توانید نتیجه را با جمنای تایید یا ثبت کنید.")
                    break
                }
            }
        }
    }

    fun stopSet() {
        _isRunning.value = false
        timerJob?.cancel()
        timerJob = null
        _isPhaseDown.value = false
        _motionLevel.value = 0f
    }

    fun resetSet() {
        stopSet()
        _repCount.value = 0
        _elapsedSeconds.value = 0
        _aiState.value = AiCheckState.Idle
        _sensorHintFa.value = "آماده شروع"
    }

    fun clearActiveDuel() {
        _activeDuelId.value = null
    }

    fun startDuelAttempt(duel: PushUpDuelDoc) {
        if (duel.hasUserSubmitted(currentUserId)) {
            _infoEvents.tryEmit("رکورد شما قبلاً در این دوئل ثبت شده است.")
            return
        }
        resetSet()
        _activeDuelId.value = duel.id
        _targetSeconds.value = duel.targetSeconds.toInt().let { if (it in listOf(30, 60, 120)) it else 60 }
        _selectedTab.value = ArenaTab.PLAY
        _infoEvents.tryEmit("حالت دوئل فعال شد! پس از اتمام، دکمه «ثبت رکورد» را بزنید.")
    }

    fun incrementRep() {
        _repCount.value = (_repCount.value + 1).coerceAtMost(2000)
    }

    fun decrementRep() {
        _repCount.value = (_repCount.value - 1).coerceAtLeast(0)
    }

    fun updateDetectionState(isDown: Boolean, motion: Float = 0f, hintFa: String? = null) {
        _isPhaseDown.value = isDown
        _motionLevel.value = motion.coerceIn(0f, 1f)
        if (!hintFa.isNullOrBlank()) {
            _sensorHintFa.value = hintFa
        }
    }

    fun verifyWithGemini(frames: List<Bitmap>) {
        if (_aiState.value is AiCheckState.Analyzing) return
        if (frames.isEmpty()) {
            _aiState.value = AiCheckState.Error(
                "ابتدا در حالت دوربین یک ست شنا شروع کنید تا فریم‌های حرکت ثبت شوند."
            )
            return
        }
        stopSet()
        viewModelScope.launch {
            _aiState.value = AiCheckState.Analyzing
            try {
                val result = aiAnalyzer.verifyPushUpFrames(
                    frames = frames,
                    liveDetectedReps = _repCount.value,
                    durationSeconds = _elapsedSeconds.value.coerceAtLeast(1)
                )
                _aiState.value = AiCheckState.Verified(result)
                _infoEvents.tryEmit("تحلیل هوش مصنوعی جمنای با موفقیت انجام شد!")
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.e(TAG, "Gemini verification failed", e)
                _aiState.value = AiCheckState.Error(aiAnalyzer.toUserFriendlyMessage(e))
            }
        }
    }

    fun saveCurrentSession() {
        if (_isSaving.value) return
        val verifiedResult = (_aiState.value as? AiCheckState.Verified)?.result
        val finalReps = (verifiedResult?.verifiedReps ?: _repCount.value).coerceAtLeast(0)
        if (finalReps <= 0) {
            _errorEvents.tryEmit("حداقل ۱ حرکت شنا ثبت کنید تا در لیدربرد ذخیره شود.")
            return
        }
        stopSet()
        val activeDuel = _activeDuelId.value

        viewModelScope.launch {
            _isSaving.value = true
            try {
                val sessionResult = repository.recordSessionAndLeaderboard(
                    userId = currentUserId,
                    monthKey = monthKey,
                    request = RecordPushUpSessionRequest(
                        reps = finalReps,
                        rawReps = _repCount.value,
                        aiVerified = verifiedResult != null,
                        mode = _selectedMode.value,
                        durationSeconds = _elapsedSeconds.value.coerceAtLeast(1),
                        formScore = verifiedResult?.formScore ?: 0,
                        feedbackFa = verifiedResult?.summaryFa.orEmpty(),
                        displayName = currentUserDisplayName.ifBlank { "ورزشکار ارسلان دوجو" },
                        duelId = activeDuel.orEmpty()
                    )
                )
                if (sessionResult.isFailure) {
                    _errorEvents.tryEmit("ذخیره رکورد روی سرور ناموفق بود. دوباره تلاش کنید.")
                    return@launch
                }

                if (!activeDuel.isNullOrBlank()) {
                    val duelResult = repository.submitDuelScore(
                        duelId = activeDuel,
                        reps = finalReps,
                        aiVerified = verifiedResult != null,
                        formScore = verifiedResult?.formScore ?: 0
                    )
                    if (duelResult.isSuccess) {
                        _activeDuelId.value = null
                        _infoEvents.tryEmit("رکورد در لیدربرد ماهانه و دوئل ثبت شد!")
                        _selectedTab.value = ArenaTab.DUELS
                    } else {
                        _errorEvents.tryEmit("در لیدربرد ذخیره شد اما ثبت نتیجه دوئل ناموفق بود.")
                    }
                } else {
                    _infoEvents.tryEmit("$finalReps شنا با موفقیت در لیدربرد ماهانه ثبت شد!")
                }
                _repCount.value = 0
                _elapsedSeconds.value = 0
                _aiState.value = AiCheckState.Idle
            } finally {
                _isSaving.value = false
            }
        }
    }

    fun createDuel(targetSeconds: Int, useCurrentScore: Boolean = false) {
        if (_isSaving.value) return
        val verifiedResult = (_aiState.value as? AiCheckState.Verified)?.result
        val scoreToPost = if (useCurrentScore) (verifiedResult?.verifiedReps ?: _repCount.value) else 0
        viewModelScope.launch {
            _isSaving.value = true
            try {
                val res = repository.createOpenDuel(
                    monthKey = monthKey,
                    targetSeconds = targetSeconds,
                    creatorName = currentUserDisplayName.ifBlank { "ورزشکار" },
                    initialReps = scoreToPost,
                    initialVerified = scoreToPost > 0 && verifiedResult != null,
                    initialFormScore = verifiedResult?.formScore ?: 0
                )
                if (res.isSuccess) {
                    _infoEvents.tryEmit("چالش دوئل جدید ساخته شد و برای بقیه ورزشکاران قابل مشاهده است!")
                } else {
                    _errorEvents.tryEmit("ساخت دوئل ناموفق بود. لطفاً دوباره تلاش کنید.")
                }
            } finally {
                _isSaving.value = false
            }
        }
    }

    fun joinDuel(duel: PushUpDuelDoc) {
        if (_isSaving.value) return
        viewModelScope.launch {
            _isSaving.value = true
            try {
                val res = repository.joinDuel(
                    duelId = duel.id,
                    opponentName = currentUserDisplayName.ifBlank { "ورزشکار" }
                )
                if (res.isSuccess) {
                    _infoEvents.tryEmit("دوئل قبول شد! حالا رکورد خودتان را ثبت کنید.")
                    _activeDuelId.value = duel.id
                    _targetSeconds.value = duel.targetSeconds.toInt().let { if (it in listOf(30, 60, 120)) it else 60 }
                    _repCount.value = 0
                    _elapsedSeconds.value = 0
                    _aiState.value = AiCheckState.Idle
                    _selectedTab.value = ArenaTab.PLAY
                } else {
                    _errorEvents.tryEmit("قبول دوئل ناموفق بود. شاید کس دیگری زودتر قبول کرده باشد.")
                }
            } finally {
                _isSaving.value = false
            }
        }
    }

    fun cancelDuel(duel: PushUpDuelDoc) {
        if (duel.resolvedStatus() != DuelStatus.OPEN || duel.creatorId != currentUserId) return
        viewModelScope.launch {
            val res = repository.cancelOpenDuel(duel.id)
            if (res.isSuccess) {
                _infoEvents.tryEmit("دوئل لغو شد.")
            } else {
                _errorEvents.tryEmit("لغو دوئل انجام نشد.")
            }
        }
    }

    override fun onCleared() {
        timerJob?.cancel()
        super.onCleared()
    }
}
