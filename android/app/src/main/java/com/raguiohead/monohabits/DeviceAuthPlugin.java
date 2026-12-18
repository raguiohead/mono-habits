package com.raguiohead.monohabits;

import android.os.Build;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Desbloqueio do app pela biometria ou pelo bloqueio de tela do aparelho (BiometricPrompt).
 * Existe porque a WebView do Android não oferece WebAuthn, que é o que a versão web usa.
 * Como o PIN, é uma trava de interface: não protege nem criptografa dados.
 */
@CapacitorPlugin(name = "DeviceAuth")
public class DeviceAuthPlugin extends Plugin {

    /** Biometria; a partir do Android 11 também aceita o PIN/padrão/senha do aparelho */
    private static int authenticators() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return BiometricManager.Authenticators.BIOMETRIC_WEAK
                | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        }
        return BiometricManager.Authenticators.BIOMETRIC_WEAK;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        int status = BiometricManager.from(getContext()).canAuthenticate(authenticators());
        JSObject result = new JSObject();
        result.put("available", status == BiometricManager.BIOMETRIC_SUCCESS);
        call.resolve(result);
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        final String title = call.getString("title", "Desbloquear MONO // HABITS");
        final FragmentActivity activity = getActivity();
        if (activity == null) {
            resolveVerified(call, false);
            return;
        }

        activity.runOnUiThread(() -> {
            BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setAllowedAuthenticators(authenticators());
            // Sem o bloqueio de tela como alternativa, o Android exige um botão de cancelar
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
                info.setNegativeButtonText("Usar o PIN");
            }

            BiometricPrompt prompt = new BiometricPrompt(
                activity,
                ContextCompat.getMainExecutor(activity),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                        resolveVerified(call, true);
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                        // Cancelado, sem biometria cadastrada, muitas tentativas etc.
                        resolveVerified(call, false);
                    }
                    // onAuthenticationFailed (digital não reconhecida) não encerra: o prompt deixa tentar de novo
                }
            );

            try {
                prompt.authenticate(info.build());
            } catch (Exception e) {
                resolveVerified(call, false);
            }
        });
    }

    private static void resolveVerified(PluginCall call, boolean verified) {
        JSObject result = new JSObject();
        result.put("verified", verified);
        call.resolve(result);
    }
}
