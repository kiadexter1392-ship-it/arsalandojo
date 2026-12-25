package com.example.data

import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.snapshots
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.tasks.await

class PushUpRepository(
    private val db: FirebaseFirestore,
    private val auth: FirebaseAuth = FirebaseAuth.getInstance()
) {
    private fun requireUserId(): String {
        val uid = auth.currentUser?.uid
        check(!uid.isNullOrBlank()) {
            "User must be signed in with Google before accessing push-up arena."
        }
        return uid
    }

    private fun extractFirestoreError(error: Throwable): FirebaseFirestoreException? =
        generateSequence(error) { it.cause }
            .filterIsInstance<FirebaseFirestoreException>()
            .firstOrNull()

    fun observeUserSessions(userId: String): Flow<List<PushUpSessionDoc>> = flow {
        val uid = requireUserId()
        check(uid == userId) { "Signed-in user mismatch while observing push-up sessions." }
        val colRef = db.collection("users").document(uid).collection("pushupSessions")
        emitAll(
            colRef.orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(50)
                .snapshots()
                .map { snap ->
                    snap.toObjects(
                        PushUpSessionDoc::class.java,
                        DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                    )
                }
                .catch { error ->
                    val fe = extractFirestoreError(error)
                    if (fe == null && error is CancellationException) throw error
                    if (auth.currentUser?.uid == uid) {
                        handleFirestoreError(fe ?: error, OperationType.LIST, colRef.path)
                    }
                    throw error
                }
        )
    }

    fun observeMonthlyLeaderboard(monthKey: String): Flow<List<MonthlyLeaderboardEntryDoc>> = flow {
        val uid = requireUserId()
        val colRef = db.collection("pushupLeaderboards").document(monthKey).collection("entries")
        emitAll(
            colRef.orderBy("totalReps", Query.Direction.DESCENDING)
                .limit(100)
                .snapshots()
                .map { snap ->
                    snap.toObjects(
                        MonthlyLeaderboardEntryDoc::class.java,
                        DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                    ).sortedWith(
                        compareByDescending<MonthlyLeaderboardEntryDoc> { it.totalReps }
                            .thenByDescending { it.aiVerifiedReps }
                            .thenByDescending { it.bestSetReps }
                    )
                }
                .catch { error ->
                    val fe = extractFirestoreError(error)
                    if (fe == null && error is CancellationException) throw error
                    if (auth.currentUser?.uid == uid) {
                        handleFirestoreError(fe ?: error, OperationType.LIST, colRef.path)
                    }
                    throw error
                }
        )
    }

    fun observeOpenDuels(): Flow<List<PushUpDuelDoc>> = flow {
        val uid = requireUserId()
        val query = db.collection("pushupDuels")
            .whereEqualTo("status", DuelStatus.OPEN.raw)
            .limit(50)
        emitAll(
            query.snapshots()
                .map { snap ->
                    snap.toObjects(
                        PushUpDuelDoc::class.java,
                        DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                    ).sortedByDescending { it.createdAt?.toDate()?.time ?: 0L }
                }
                .catch { error ->
                    val fe = extractFirestoreError(error)
                    if (fe == null && error is CancellationException) throw error
                    if (auth.currentUser?.uid == uid) {
                        handleFirestoreError(fe ?: error, OperationType.LIST, "pushupDuels[OPEN]")
                    }
                    throw error
                }
        )
    }

    fun observeMyDuels(userId: String): Flow<List<PushUpDuelDoc>> = flow {
        val uid = requireUserId()
        check(uid == userId) { "Signed-in user mismatch while observing duels." }
        val query = db.collection("pushupDuels")
            .whereArrayContains("memberUids", uid)
            .limit(50)
        emitAll(
            query.snapshots()
                .map { snap ->
                    snap.toObjects(
                        PushUpDuelDoc::class.java,
                        DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                    ).sortedByDescending { it.updatedAt?.toDate()?.time ?: it.createdAt?.toDate()?.time ?: 0L }
                }
                .catch { error ->
                    val fe = extractFirestoreError(error)
                    if (fe == null && error is CancellationException) throw error
                    if (auth.currentUser?.uid == uid) {
                        handleFirestoreError(fe ?: error, OperationType.LIST, "pushupDuels[member=$uid]")
                    }
                    throw error
                }
        )
    }

    suspend fun recordSessionAndLeaderboard(
        userId: String,
        monthKey: String,
        request: RecordPushUpSessionRequest
    ): Result<String> {
        var path = "users/$userId/pushupSessions"
        return try {
            val uid = requireUserId()
            check(uid == userId) { "Signed-in user mismatch; refusing cross-user write." }

            val reps = request.reps.coerceIn(1, 2000)
            val rawReps = request.rawReps.coerceIn(0, 2000)
            val duration = request.durationSeconds.coerceIn(1, 3600)
            val formScore = if (request.aiVerified) request.formScore.coerceIn(0, 100) else 0
            val feedback = request.feedbackFa.trim().take(600)
            val displayName = request.displayName.trim().ifBlank { "ورزشکار ارسلان دوجو" }.take(120)
            val duelId = request.duelId.trim().take(128)

            val sessionRef = db.collection("users").document(uid).collection("pushupSessions").document()
            val lbRef = db.collection("pushupLeaderboards").document(monthKey).collection("entries").document(uid)
            path = lbRef.path

            db.runTransaction { tx ->
                val lbSnap = tx.get(lbRef)
                val sessionPayload = mapOf(
                    "userId" to uid,
                    "monthKey" to monthKey,
                    "reps" to reps.toLong(),
                    "rawReps" to rawReps.toLong(),
                    "aiVerified" to request.aiVerified,
                    "mode" to request.mode.raw,
                    "durationSeconds" to duration.toLong(),
                    "formScore" to formScore.toLong(),
                    "feedbackFa" to feedback,
                    "duelId" to duelId,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
                tx.set(sessionRef, sessionPayload)

                if (!lbSnap.exists()) {
                    val createLb = mapOf(
                        "userId" to uid,
                        "displayName" to displayName,
                        "monthKey" to monthKey,
                        "totalReps" to reps.toLong(),
                        "bestSetReps" to reps.toLong(),
                        "sessionsCount" to 1L,
                        "aiVerifiedReps" to if (request.aiVerified) reps.toLong() else 0L,
                        "aiVerifiedSessions" to if (request.aiVerified) 1L else 0L,
                        "bestFormScore" to formScore.toLong(),
                        "lastMode" to request.mode.raw,
                        "createdAt" to FieldValue.serverTimestamp(),
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                    tx.set(lbRef, createLb)
                } else {
                    val curTotal = lbSnap.getLong("totalReps") ?: 0L
                    val curBest = lbSnap.getLong("bestSetReps") ?: 0L
                    val curSessions = lbSnap.getLong("sessionsCount") ?: 0L
                    val curAiReps = lbSnap.getLong("aiVerifiedReps") ?: 0L
                    val curAiSessions = lbSnap.getLong("aiVerifiedSessions") ?: 0L
                    val curBestForm = lbSnap.getLong("bestFormScore") ?: 0L

                    val nextTotal = (curTotal + reps.toLong()).coerceAtMost(100_000L)
                    val nextAiReps = (curAiReps + if (request.aiVerified) reps.toLong() else 0L).coerceAtMost(nextTotal)

                    tx.update(
                        lbRef,
                        mapOf(
                            "displayName" to displayName,
                            "totalReps" to nextTotal,
                            "bestSetReps" to maxOf(curBest, reps.toLong()).coerceAtMost(2000L),
                            "sessionsCount" to (curSessions + 1L).coerceAtMost(5000L),
                            "aiVerifiedReps" to nextAiReps,
                            "aiVerifiedSessions" to (curAiSessions + if (request.aiVerified) 1L else 0L).coerceAtMost(5000L),
                            "bestFormScore" to maxOf(curBestForm, formScore.toLong()).coerceAtMost(100L),
                            "lastMode" to request.mode.raw,
                            "updatedAt" to FieldValue.serverTimestamp()
                        )
                    )
                }
            }.await()

            Result.success(sessionRef.id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    suspend fun createOpenDuel(
        monthKey: String,
        targetSeconds: Int,
        creatorName: String,
        initialReps: Int = 0,
        initialVerified: Boolean = false,
        initialFormScore: Int = 0
    ): Result<String> {
        var path = "pushupDuels"
        return try {
            val uid = requireUserId()
            val safeDuration = when (targetSeconds) {
                30, 60, 120 -> targetSeconds
                else -> 60
            }
            val safeName = creatorName.trim().ifBlank { "ورزشکار" }.take(120)
            val hasInitialScore = initialReps > 0
            val safeReps = if (hasInitialScore) initialReps.coerceIn(1, 2000) else 0
            val safeForm = if (hasInitialScore && initialVerified) initialFormScore.coerceIn(0, 100) else 0
            val safeVerified = hasInitialScore && initialVerified

            val docRef = db.collection("pushupDuels").document()
            path = docRef.path

            val payload = mapOf(
                "monthKey" to monthKey,
                "status" to DuelStatus.OPEN.raw,
                "targetSeconds" to safeDuration.toLong(),
                "creatorId" to uid,
                "creatorName" to safeName,
                "creatorReps" to safeReps.toLong(),
                "creatorVerified" to safeVerified,
                "creatorFormScore" to safeForm.toLong(),
                "creatorSubmitted" to hasInitialScore,
                "opponentId" to "",
                "opponentName" to "",
                "opponentReps" to 0L,
                "opponentVerified" to false,
                "opponentFormScore" to 0L,
                "opponentSubmitted" to false,
                "winnerId" to "",
                "memberUids" to listOf(uid),
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            )
            docRef.set(payload).await()
            Result.success(docRef.id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun joinDuel(duelId: String, opponentName: String): Result<Unit> {
        val docRef = db.collection("pushupDuels").document(duelId)
        return try {
            val uid = requireUserId()
            val safeName = opponentName.trim().ifBlank { "ورزشکار" }.take(120)
            db.runTransaction { tx ->
                val snap = tx.get(docRef)
                check(snap.exists()) { "دوئل پیدا نشد." }
                val status = snap.getString("status")
                val creatorId = snap.getString("creatorId").orEmpty()
                check(status == DuelStatus.OPEN.raw) { "این دوئل دیگر در انتظار حریف نیست." }
                check(creatorId.isNotBlank() && creatorId != uid) { "نمی‌توانید با خودتان دوئل بسازید." }
                tx.update(
                    docRef,
                    mapOf(
                        "status" to DuelStatus.ACTIVE.raw,
                        "opponentId" to uid,
                        "opponentName" to safeName,
                        "memberUids" to listOf(creatorId, uid),
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                )
            }.await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, docRef.path)
            Result.failure(e)
        }
    }

    suspend fun submitDuelScore(
        duelId: String,
        reps: Int,
        aiVerified: Boolean,
        formScore: Int
    ): Result<Unit> {
        val docRef = db.collection("pushupDuels").document(duelId)
        return try {
            val uid = requireUserId()
            val safeReps = reps.coerceIn(1, 2000).toLong()
            val safeForm = if (aiVerified) formScore.coerceIn(0, 100).toLong() else 0L

            db.runTransaction { tx ->
                val snap = tx.get(docRef)
                check(snap.exists()) { "دوئل پیدا نشد." }
                val status = snap.getString("status").orEmpty()
                val creatorId = snap.getString("creatorId").orEmpty()
                val opponentId = snap.getString("opponentId").orEmpty()
                val creatorReps = snap.getLong("creatorReps") ?: 0L
                val opponentReps = snap.getLong("opponentReps") ?: 0L
                val creatorSubmitted = snap.getBoolean("creatorSubmitted") ?: false
                val opponentSubmitted = snap.getBoolean("opponentSubmitted") ?: false

                when (uid) {
                    creatorId -> {
                        check(!creatorSubmitted) { "رکورد شما قبلاً در این دوئل ثبت شده است." }
                        check(status == DuelStatus.OPEN.raw || status == DuelStatus.ACTIVE.raw) {
                            "این دوئل دیگر فعال نیست."
                        }
                        val updates = mutableMapOf<String, Any>(
                            "creatorReps" to safeReps,
                            "creatorVerified" to aiVerified,
                            "creatorFormScore" to safeForm,
                            "creatorSubmitted" to true,
                            "updatedAt" to FieldValue.serverTimestamp()
                        )
                        if (opponentSubmitted) {
                            val winner = when {
                                safeReps > opponentReps -> creatorId
                                opponentReps > safeReps -> opponentId
                                else -> "DRAW"
                            }
                            updates["status"] = DuelStatus.COMPLETED.raw
                            updates["winnerId"] = winner
                        }
                        tx.update(docRef, updates)
                    }
                    opponentId -> {
                        check(!opponentSubmitted) { "رکورد شما قبلاً در این دوئل ثبت شده است." }
                        check(status == DuelStatus.ACTIVE.raw) { "این دوئل هنوز فعال نشده یا پایان یافته است." }
                        val updates = mutableMapOf<String, Any>(
                            "opponentReps" to safeReps,
                            "opponentVerified" to aiVerified,
                            "opponentFormScore" to safeForm,
                            "opponentSubmitted" to true,
                            "updatedAt" to FieldValue.serverTimestamp()
                        )
                        if (creatorSubmitted) {
                            val winner = when {
                                creatorReps > safeReps -> creatorId
                                safeReps > creatorReps -> opponentId
                                else -> "DRAW"
                            }
                            updates["status"] = DuelStatus.COMPLETED.raw
                            updates["winnerId"] = winner
                        }
                        tx.update(docRef, updates)
                    }
                    else -> throw IllegalStateException("شما در این دوئل شرکت ندارید.")
                }
            }.await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, docRef.path)
            Result.failure(e)
        }
    }

    suspend fun cancelOpenDuel(duelId: String): Result<Unit> {
        val docRef = db.collection("pushupDuels").document(duelId)
        return try {
            requireUserId()
            docRef.update(
                mapOf(
                    "status" to DuelStatus.CANCELLED.raw,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, docRef.path)
            Result.failure(e)
        }
    }
}
