package com.example

import android.graphics.Color as AndroidColor
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.example.auth.attemptAutoSignIn
import com.example.auth.authStateFlow
import com.example.auth.requestGoogleIdTokenForPortal
import com.example.auth.signOut
import com.example.data.DojoCloudRepository
import com.example.data.PushUpAiAnalyzer
import com.example.data.PushUpRepository
import com.example.ui.screens.AuthCardContent
import com.example.ui.screens.DojoPortalScreen
import com.example.ui.screens.ProgressDashboardScreen
import com.example.ui.screens.PushUpArenaScreen
import com.example.ui.theme.ArslanDojoTheme
import com.example.ui.theme.DojoGold
import com.example.ui.theme.DojoInk
import com.example.ui.viewmodel.ProgressViewModel
import com.example.ui.viewmodel.PushUpArenaViewModel
import com.example.util.configureAppCheck
import com.example.util.isCurrentlyConnected
import com.example.util.observeConnectivity
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

@Serializable
object PortalRoute

@Serializable
object ProgressDashboardRoute

@Serializable
object PushUpArenaRoute

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Configure App Check with launch intent before setContent, ViewModels, or Firebase calls.
        configureAppCheck(this, intent)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
        )
        setContent {
            ArslanDojoTheme {
                AppNavigation()
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AppNavigation() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val credentialManager = remember(context) { CredentialManager.create(context) }
    val auth = remember { FirebaseAuth.getInstance() }
    val currentUser by auth.authStateFlow().collectAsStateWithLifecycle(initialValue = auth.currentUser)

    val navController = rememberNavController()
    val snackbarHostState = remember { SnackbarHostState() }

    val networkDisconnectedMsg = stringResource(R.string.error_network_disconnected)
    val networkRestoredMsg = stringResource(R.string.error_network_restored)
    val retryActionLabel = stringResource(R.string.action_retry)
    val googleCancelledMsg = stringResource(R.string.auth_portal_google_cancelled)

    var isCheckingAutoSignIn by remember { mutableStateOf(auth.currentUser == null) }
    var isGoogleSigningIn by remember { mutableStateOf(false) }
    var googleAuthError by remember { mutableStateOf<String?>(null) }
    var portalGoogleIdToken by remember { mutableStateOf<String?>(null) }
    var portalGoogleTokenTick by remember { mutableIntStateOf(0) }
    var showAuthSheet by rememberSaveable { mutableStateOf(false) }
    var openProgressAfterSignIn by rememberSaveable { mutableStateOf(false) }
    var openArenaAfterSignIn by rememberSaveable { mutableStateOf(false) }
    var reloadSignal by remember { mutableIntStateOf(0) }

    LaunchedEffect(Unit) {
        if (auth.currentUser == null) {
            isCheckingAutoSignIn = true
            attemptAutoSignIn(
                context = context,
                credentialManager = credentialManager,
                onAuthSuccess = { isCheckingAutoSignIn = false },
                onUnauthenticated = { isCheckingAutoSignIn = false },
                scope = scope
            )
        } else {
            isCheckingAutoSignIn = false
        }
    }

    val connectivityFlow = remember(context) { observeConnectivity(context.applicationContext) }
    val isConnected by connectivityFlow.collectAsStateWithLifecycle(
        initialValue = isCurrentlyConnected(context.applicationContext)
    )

    val user = currentUser
    val progressViewModel: ProgressViewModel? = if (user != null) {
        viewModel(
            key = user.uid,
            factory = viewModelFactory {
                initializer {
                    val app = checkNotNull(this[APPLICATION_KEY]) {
                        "APPLICATION_KEY missing from CreationExtras"
                    }
                    val databaseId = app.getString(R.string.firestore_database_id)
                    val db = FirebaseFirestore.getInstance(databaseId)
                    ProgressViewModel(
                        cloudRepository = DojoCloudRepository(db = db),
                        currentUserId = user.uid,
                        connectivityFlow = connectivityFlow,
                        initialConnected = isCurrentlyConnected(app),
                        cloudLoadErrorMessage = app.getString(R.string.error_server_connection),
                        progressSavedMessage = app.getString(R.string.progress_saved_success),
                        progressSaveErrorMessage = app.getString(R.string.progress_save_error)
                    )
                }
            }
        )
    } else {
        null
    }

    val arenaViewModel: PushUpArenaViewModel? = if (user != null) {
        viewModel(
            key = "arena_${user.uid}",
            factory = viewModelFactory {
                initializer {
                    val app = checkNotNull(this[APPLICATION_KEY]) {
                        "APPLICATION_KEY missing from CreationExtras"
                    }
                    val databaseId = app.getString(R.string.firestore_database_id)
                    val db = FirebaseFirestore.getInstance(databaseId)
                    PushUpArenaViewModel(
                        repository = PushUpRepository(db = db),
                        aiAnalyzer = PushUpAiAnalyzer(),
                        currentUserId = user.uid,
                        currentUserDisplayName = user.displayName
                            ?.takeIf { it.isNotBlank() }
                            ?: user.email?.substringBefore("@").orEmpty()
                    )
                }
            }
        )
    } else {
        null
    }

    var previousConnected by remember { mutableStateOf<Boolean?>(null) }

    LaunchedEffect(isConnected) {
        val prev = previousConnected
        previousConnected = isConnected
        if (!isConnected && (prev == null || prev == true)) {
            snackbarHostState.currentSnackbarData?.dismiss()
            val result = snackbarHostState.showSnackbar(
                message = networkDisconnectedMsg,
                actionLabel = retryActionLabel,
                duration = SnackbarDuration.Long
            )
            if (result == SnackbarResult.ActionPerformed) {
                reloadSignal++
            }
        } else if (prev == false && isConnected) {
            snackbarHostState.currentSnackbarData?.dismiss()
            reloadSignal++
            snackbarHostState.showSnackbar(
                message = networkRestoredMsg,
                duration = SnackbarDuration.Short
            )
        }
    }

    LaunchedEffect(user?.uid) {
        if (user != null) {
            isCheckingAutoSignIn = false
            googleAuthError = null
            showAuthSheet = false
            if (openProgressAfterSignIn) {
                openProgressAfterSignIn = false
                navController.navigate(ProgressDashboardRoute) { launchSingleTop = true }
            } else if (openArenaAfterSignIn) {
                openArenaAfterSignIn = false
                navController.navigate(PushUpArenaRoute) { launchSingleTop = true }
            }
        }
    }

    LaunchedEffect(progressViewModel) {
        val vm = progressViewModel ?: return@LaunchedEffect
        vm.errorEvents.collect { message ->
            snackbarHostState.currentSnackbarData?.dismiss()
            snackbarHostState.showSnackbar(
                message = message,
                duration = SnackbarDuration.Long
            )
        }
    }

    LaunchedEffect(progressViewModel) {
        val vm = progressViewModel ?: return@LaunchedEffect
        vm.infoEvents.collect { message ->
            snackbarHostState.currentSnackbarData?.dismiss()
            snackbarHostState.showSnackbar(
                message = message,
                duration = SnackbarDuration.Short
            )
        }
    }

    LaunchedEffect(arenaViewModel) {
        val vm = arenaViewModel ?: return@LaunchedEffect
        vm.errorEvents.collect { message ->
            snackbarHostState.currentSnackbarData?.dismiss()
            snackbarHostState.showSnackbar(
                message = message,
                duration = SnackbarDuration.Long
            )
        }
    }

    LaunchedEffect(arenaViewModel) {
        val vm = arenaViewModel ?: return@LaunchedEffect
        vm.infoEvents.collect { message ->
            snackbarHostState.currentSnackbarData?.dismiss()
            snackbarHostState.showSnackbar(
                message = message,
                duration = SnackbarDuration.Short
            )
        }
    }

    fun triggerPortalGoogleSignIn() {
        if (isGoogleSigningIn) return
        googleAuthError = null
        isGoogleSigningIn = true
        requestGoogleIdTokenForPortal(
            context = context,
            credentialManager = credentialManager,
            onIdTokenReady = { idToken ->
                isGoogleSigningIn = false
                googleAuthError = null
                portalGoogleIdToken = idToken
                portalGoogleTokenTick++
            },
            onAuthError = { msg ->
                isGoogleSigningIn = false
                googleAuthError = msg
                scope.launch {
                    snackbarHostState.currentSnackbarData?.dismiss()
                    snackbarHostState.showSnackbar(
                        message = msg,
                        duration = SnackbarDuration.Long
                    )
                }
            },
            scope = scope,
            onAuthCancelled = {
                isGoogleSigningIn = false
                googleAuthError = googleCancelledMsg
                scope.launch {
                    snackbarHostState.currentSnackbarData?.dismiss()
                    snackbarHostState.showSnackbar(
                        message = googleCancelledMsg,
                        duration = SnackbarDuration.Long
                    )
                }
            }
        )
    }

    fun handleSignOut() {
        openProgressAfterSignIn = false
        openArenaAfterSignIn = false
        signOut(
            credentialManager = credentialManager,
            scope = scope,
            onSignOutComplete = {
                navController.popBackStack(PortalRoute, inclusive = false)
            }
        )
    }

    Scaffold(
        containerColor = Color.Transparent,
        contentWindowInsets = WindowInsets(0),
        snackbarHost = {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                SnackbarHost(
                    hostState = snackbarHostState,
                    modifier = Modifier
                        .navigationBarsPadding()
                        .imePadding()
                        .testTag("error_snackbar")
                ) { data ->
                    Snackbar(
                        snackbarData = data,
                        containerColor = DojoInk,
                        contentColor = Color.White,
                        actionColor = DojoGold
                    )
                }
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            NavHost(
                navController = navController,
                startDestination = PortalRoute,
                enterTransition = { fadeIn(tween(180)) },
                exitTransition = { fadeOut(tween(140)) },
                popEnterTransition = { fadeIn(tween(180)) },
                popExitTransition = { fadeOut(tween(140)) }
            ) {
                composable<PortalRoute> {
                    DojoPortalScreen(
                        reloadSignal = reloadSignal,
                        isGoogleSignedIn = user != null,
                        googleUserEmail = user?.email.orEmpty(),
                        isGoogleSigningIn = isGoogleSigningIn,
                        googleAuthError = googleAuthError,
                        portalGoogleIdToken = portalGoogleIdToken,
                        portalGoogleTokenTick = portalGoogleTokenTick,
                        onPortalGoogleTokenConsumed = { portalGoogleIdToken = null },
                        onGoogleSignInClick = { triggerPortalGoogleSignIn() },
                        onOpenProgressDashboard = {
                            if (user != null) {
                                navController.navigate(ProgressDashboardRoute) {
                                    launchSingleTop = true
                                }
                            } else {
                                googleAuthError = null
                                openArenaAfterSignIn = false
                                openProgressAfterSignIn = true
                                showAuthSheet = true
                            }
                        },
                        onOpenPushUpArena = {
                            if (user != null) {
                                navController.navigate(PushUpArenaRoute) {
                                    launchSingleTop = true
                                }
                            } else {
                                googleAuthError = null
                                openProgressAfterSignIn = false
                                openArenaAfterSignIn = true
                                showAuthSheet = true
                            }
                        },
                        onToast = { message ->
                            scope.launch {
                                snackbarHostState.currentSnackbarData?.dismiss()
                                snackbarHostState.showSnackbar(
                                    message = message,
                                    duration = SnackbarDuration.Long
                                )
                            }
                        }
                    )
                }
                composable<ProgressDashboardRoute> {
                    val vm = progressViewModel
                    val activeUser = user
                    if (vm != null && activeUser != null) {
                        ProgressDashboardScreen(
                            viewModel = vm,
                            userDisplayName = activeUser.displayName.orEmpty(),
                            userEmail = activeUser.email.orEmpty(),
                            onSignOut = { handleSignOut() },
                            onBack = { navController.popBackStack() }
                        )
                    } else {
                        LaunchedEffect(Unit) {
                            navController.popBackStack(PortalRoute, inclusive = false)
                        }
                    }
                }
                composable<PushUpArenaRoute> {
                    val vm = arenaViewModel
                    if (vm != null && user != null) {
                        PushUpArenaScreen(
                            viewModel = vm,
                            onBack = { navController.popBackStack() }
                        )
                    } else {
                        LaunchedEffect(Unit) {
                            navController.popBackStack(PortalRoute, inclusive = false)
                        }
                    }
                }
            }
        }
    }

    if (showAuthSheet && user == null) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = {
                showAuthSheet = false
                openProgressAfterSignIn = false
                openArenaAfterSignIn = false
                googleAuthError = null
            },
            sheetState = sheetState,
            containerColor = Color(0xFFF4F4F5)
        ) {
            Box(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 12.dp)
            ) {
                AuthCardContent(
                    isCheckingAutoSignIn = isCheckingAutoSignIn,
                    subtitle = stringResource(
                        if (openArenaAfterSignIn) R.string.arena_auth_sheet_subtitle
                        else R.string.auth_portal_sheet_subtitle
                    ),
                    externalErrorMessage = googleAuthError,
                    onAuthSuccess = {
                        showAuthSheet = false
                    }
                )
            }
        }
    }
}
