import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ipo_tracker/core/constants/api_constants.dart';
import 'package:ipo_tracker/screens/auth/login_screen.dart';

void main() {
  test('ApiConstants defines OTP reset endpoints alongside password hint', () {
    expect(ApiConstants.forgotPassword, '/api/auth/forgot-password');
    expect(ApiConstants.resetPassword, '/api/auth/reset-password');
    expect(ApiConstants.forgotPasswordHint, '/api/auth/forgot-password-hint');
  });

  testWidgets('ForgotPasswordOtpDialog supports OTP reset flow', (tester) async {
    String? requestedEmail;
    String? resetEmail;
    String? resetOtp;
    String? resetNewPassword;
    String? successEmail;

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => ElevatedButton(
              onPressed: () => showDialog<void>(
                context: context,
                builder: (_) => ForgotPasswordOtpDialog(
                  initialEmail: 'user@example.com',
                  requestOtp: (email) async {
                    requestedEmail = email;
                    return (
                      success: true,
                      message:
                          'If an account matches that email, a 6-digit verification code has been sent.',
                    );
                  },
                  resetPassword: ({
                    required String email,
                    required String otp,
                    required String newPassword,
                  }) async {
                    resetEmail = email;
                    resetOtp = otp;
                    resetNewPassword = newPassword;
                    return (
                      success: true,
                      message: 'Password updated successfully.',
                    );
                  },
                  onOpenPasswordHint: (_) {},
                  onResetSuccess: (email, _) {
                    successEmail = email;
                  },
                ),
              ),
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();

    expect(find.text('Reset Password'), findsOneWidget);
    expect(find.text('Use password hint instead'), findsOneWidget);

    await tester.tap(find.text('Send OTP'));
    await tester.pumpAndSettle();

    expect(requestedEmail, 'user@example.com');
    expect(find.text('Enter Reset Code'), findsOneWidget);

    final fields = find.byType(TextField);
    await tester.enterText(fields.at(0), '123456');
    await tester.enterText(fields.at(1), 'secret123');
    await tester.enterText(fields.at(2), 'mismatch');

    await tester.tap(find.widgetWithText(ElevatedButton, 'Reset Password'));
    await tester.pumpAndSettle();
    expect(find.text('Passwords do not match.'), findsOneWidget);
    expect(resetOtp, isNull);

    await tester.enterText(fields.at(2), 'secret123');
    await tester.tap(find.widgetWithText(ElevatedButton, 'Reset Password'));
    await tester.pumpAndSettle();

    expect(resetEmail, 'user@example.com');
    expect(resetOtp, '123456');
    expect(resetNewPassword, 'secret123');
    expect(successEmail, 'user@example.com');
  });

  testWidgets('ForgotPasswordOtpDialog can switch to password hint',
      (tester) async {
    String? hintEmail;

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => ElevatedButton(
              onPressed: () => showDialog<void>(
                context: context,
                builder: (_) => ForgotPasswordOtpDialog(
                  initialEmail: 'hint@example.com',
                  requestOtp: (_) async => (success: false, message: 'down'),
                  resetPassword: ({
                    required String email,
                    required String otp,
                    required String newPassword,
                  }) async =>
                      (success: false, message: 'invalid'),
                  onOpenPasswordHint: (email) {
                    hintEmail = email;
                  },
                  onResetSuccess: (_, _) {},
                ),
              ),
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Use password hint instead'));
    await tester.pumpAndSettle();

    expect(hintEmail, 'hint@example.com');
  });
}
