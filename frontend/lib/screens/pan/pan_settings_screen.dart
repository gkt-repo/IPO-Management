import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/constants/app_colors.dart';
import '../../core/models/pan_model.dart';
import '../../core/services/notification_service.dart';
import '../../core/utils/formatters.dart';
import '../../providers/auth_provider.dart';
import '../../providers/ipo_provider.dart';
import '../../providers/notification_provider.dart';
import '../../providers/pan_provider.dart';
import '../../providers/refresh_job_provider.dart';

class PanSettingsScreen extends ConsumerStatefulWidget {
  const PanSettingsScreen({super.key});

  @override
  ConsumerState<PanSettingsScreen> createState() => _PanSettingsScreenState();
}

class _PanSettingsScreenState extends ConsumerState<PanSettingsScreen> {
  final _panController = TextEditingController();
  final _labelController = TextEditingController();
  bool _consentChecked = false;
  bool _osPermissionGranted = false;
  final _formKey = GlobalKey<FormState>();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(panProvider.notifier).fetchSavedPans();
      ref.read(notificationProvider.notifier).fetchPreferences();
      _refreshOsPermission();
    });
  }

  Future<void> _refreshOsPermission() async {
    final granted = await NotificationService.instance.isPermissionGranted();
    if (!mounted) return;
    setState(() => _osPermissionGranted = granted);
  }

  Widget _buildNotificationsCard() {
    final palette = context.palette;
    final notifState = ref.watch(notificationProvider);
    final prefs = notifState.preferences;
    final isAndroid = NotificationService.instance.isSupported;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  Icons.notifications_outlined,
                  size: 20,
                  color: palette.primaryFg,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Allotment Notifications',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 15,
                      color: palette.textPrimary,
                    ),
                  ),
                ),
                TextButton(
                  onPressed: () => context.push('/notifications'),
                  child: const Text('Inbox'),
                ),
              ],
            ),
            const SizedBox(height: 2),
            Text(
              'Checks KFintech and MUFG Intime starting at 5:00 PM IST on allotment day for applied IPOs.',
              style: TextStyle(
                fontSize: 12,
                color: palette.textSecondary,
                height: 1.35,
              ),
            ),
            if (isAndroid && !_osPermissionGranted) ...[
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: palette.infoLight.withValues(
                    alpha: context.isDarkMode ? 0.5 : 0.55,
                  ),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(
                    color: palette.accent.withValues(alpha: 0.3),
                  ),
                ),
                child: Row(
                  children: [
                    Icon(
                      Icons.notifications_off_outlined,
                      size: 18,
                      color: palette.accent,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        'Allow Android notifications to get allotment alerts.',
                        style: TextStyle(
                          fontSize: 12,
                          color: palette.textPrimary,
                        ),
                      ),
                    ),
                    TextButton(
                      onPressed: () async {
                        await NotificationService.instance
                            .requestPermissionAndSync();
                        await _refreshOsPermission();
                        if (mounted) {
                          ref
                              .read(notificationProvider.notifier)
                              .fetchPreferences();
                        }
                      },
                      child: const Text('Allow'),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 8),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text(
                'Push Notifications',
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
              ),
              subtitle: Text(
                prefs.pushConfigured
                    ? 'Android alerts using holder labels only'
                    : 'Firebase Admin key not configured on server yet',
                style: TextStyle(fontSize: 12, color: palette.textSecondary),
              ),
              value: prefs.pushNotificationsEnabled,
              onChanged: notifState.isSavingPreferences
                  ? null
                  : (value) async {
                      await ref
                          .read(notificationProvider.notifier)
                          .updatePreferences(pushNotificationsEnabled: value);
                      if (value && isAndroid) {
                        await NotificationService.instance
                            .requestPermissionAndSync();
                        await _refreshOsPermission();
                      }
                    },
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text(
                'Email Alerts (Optional)',
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
              ),
              subtitle: Text(
                prefs.emailConfigured
                    ? 'Also email allotment updates to your account'
                    : 'SMTP is not configured on server yet',
                style: TextStyle(fontSize: 12, color: palette.textSecondary),
              ),
              value: prefs.emailNotificationsEnabled,
              onChanged: notifState.isSavingPreferences
                  ? null
                  : (value) {
                      ref
                          .read(notificationProvider.notifier)
                          .updatePreferences(emailNotificationsEnabled: value);
                    },
            ),
            const SizedBox(height: 8),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                onPressed: notifState.isSendingTest
                    ? null
                    : () async {
                        final res = await ref
                            .read(notificationProvider.notifier)
                            .sendTestNotification();
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(res.message),
                            backgroundColor: res.success
                                ? AppColors.success
                                : AppColors.error,
                          ),
                        );
                      },
                icon: notifState.isSendingTest
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.send_outlined, size: 17),
                label: Text(
                  notifState.isSendingTest
                      ? 'Sending...'
                      : 'Send Test Notification',
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  void dispose() {
    _panController.dispose();
    _labelController.dispose();
    super.dispose();
  }

  Future<void> _submitAddPan() async {
    FocusScope.of(context).unfocus();
    if (!(_formKey.currentState?.validate() ?? false)) return;

    if (!_consentChecked) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Please check the statutory consent box to store and process your PAN.',
          ),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    final success = await ref.read(panProvider.notifier).addPan(
          pan: _panController.text.trim().toUpperCase(),
          consent: _consentChecked,
          label: _labelController.text.trim(),
        );

    if (!mounted) return;
    if (success) {
      _panController.clear();
      _labelController.clear();
      setState(() => _consentChecked = false);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('PAN added securely with AES-256-GCM encryption.'),
          backgroundColor: AppColors.success,
        ),
      );
      ref.read(ipoListProvider.notifier).fetchIposAndSummary(silent: true);
    } else {
      final err = ref.read(panProvider).errorMessage;
      if (err != null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(err),
            backgroundColor: AppColors.error,
          ),
        );
      }
    }
  }

  void _showEditLabelDialog(SavedPanModel pan) {
    showDialog<void>(
      context: context,
      builder: (ctx) => _EditPanLabelDialog(
        initialLabel: pan.label ?? '',
        onSave: (nextLabel) async {
          final ok = await ref.read(panProvider.notifier).updatePanLabel(
                panId: pan.id,
                label: nextLabel,
              );
          if (!mounted) return;
          if (ok) {
            ref.read(ipoListProvider.notifier).fetchIposAndSummary(silent: true);
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(
                content: Text('PAN label updated.'),
                backgroundColor: AppColors.success,
              ),
            );
          } else {
            final err = ref.read(panProvider).errorMessage ??
                'Failed to update PAN label.';
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text(err),
                backgroundColor: AppColors.error,
              ),
            );
          }
        },
      ),
    );
  }

  void _showDeleteDialog(SavedPanModel pan) {
    showDialog<void>(
      context: context,
      builder: (ctx) {
        final palette = ctx.palette;
        return AlertDialog(
          title: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: palette.errorLight,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(
                  Icons.delete_outline_rounded,
                  color: palette.error,
                  size: 20,
                ),
              ),
              const SizedBox(width: 10),
              const Expanded(child: Text('Delete Saved PAN?')),
            ],
          ),
        content: Text(
          'This will permanently delete ${pan.displayName} and its allotment history. Other saved PANs will remain unaffected.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.error,
              minimumSize: const Size(0, 42),
            ),
            onPressed: () async {
              Navigator.of(ctx).pop();
              final success =
                  await ref.read(panProvider.notifier).deletePan(pan.id);
              if (!mounted) return;
              if (success) {
                final remainingPans = ref.read(panProvider).pans;
                if (ref.read(ipoListProvider).selectedPanId == pan.id ||
                    remainingPans.isEmpty) {
                  ref.read(ipoListProvider.notifier).setPanFilter(null);
                }
                ref.read(ipoListProvider.notifier).fetchIposAndSummary();
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text('Saved PAN deleted permanently.'),
                  ),
                );
              } else {
                final err = ref.read(panProvider).errorMessage ??
                    'Failed to delete PAN.';
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(err),
                    backgroundColor: AppColors.error,
                  ),
                );
              }
            },
            child: const Text('Delete Permanently'),
          ),
        ],
      );
      },
    );
  }

  Widget _buildSavedPanCard(SavedPanModel pan, int index) {
    final palette = context.palette;
    final title = (pan.label != null && pan.label!.trim().isNotEmpty)
        ? pan.label!.trim()
        : 'PAN Card #${index + 1}';

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [
            AppColors.primaryDark,
            AppColors.primary,
            Color(0xFF1A3E8C),
          ],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(18),
        border: context.isDarkMode
            ? Border.all(color: palette.borderStrong.withValues(alpha: 0.6))
            : null,
        boxShadow: [
          BoxShadow(
            color: context.isDarkMode
                ? Colors.black.withValues(alpha: 0.35)
                : AppColors.primary.withValues(alpha: 0.2),
            blurRadius: 14,
            offset: const Offset(0, 6),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 10, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(7),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(
                    Icons.credit_card_rounded,
                    size: 16,
                    color: Colors.white,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Row(
                    children: [
                      Flexible(
                        child: Text(
                          title,
                          style: const TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                            color: Colors.white,
                          ),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 2.5,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.emerald.withValues(alpha: 0.22),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(
                            color: AppColors.emerald.withValues(alpha: 0.5),
                          ),
                        ),
                        child: const Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.check_circle_rounded,
                              size: 11,
                              color: AppColors.emerald,
                            ),
                            SizedBox(width: 4),
                            Text(
                              'ACTIVE',
                              style: TextStyle(
                                color: Colors.white,
                                fontSize: 9.5,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 0.4,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Edit label',
                  icon: Icon(
                    Icons.edit_outlined,
                    size: 19,
                    color: Colors.white.withValues(alpha: 0.85),
                  ),
                  onPressed: () => _showEditLabelDialog(pan),
                ),
                IconButton(
                  tooltip: 'Delete PAN',
                  icon: const Icon(
                    Icons.delete_outline_rounded,
                    size: 20,
                    color: Color(0xFFFCA5A5),
                  ),
                  onPressed: () => _showDeleteDialog(pan),
                ),
              ],
            ),
            const SizedBox(height: 14),
            Text(
              pan.panMasked,
              style: const TextStyle(
                fontSize: 22,
                letterSpacing: 3.0,
                fontWeight: FontWeight.w800,
                color: Colors.white,
                fontFeatures: tabularFigures,
              ),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Icon(
                  Icons.lock_outline_rounded,
                  size: 12.5,
                  color: Colors.white.withValues(alpha: 0.7),
                ),
                const SizedBox(width: 5),
                Expanded(
                  child: Text(
                    'AES-256-GCM encrypted${pan.checksCount > 0 ? ' • ${pan.checksCount} tracked IPO${pan.checksCount == 1 ? '' : 's'}' : ''}',
                    style: TextStyle(
                      fontSize: 11.5,
                      color: Colors.white.withValues(alpha: 0.75),
                      fontWeight: FontWeight.w500,
                      fontFeatures: tabularFigures,
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPanFilterCard(PanState panState, String? selectedPanId) {
    final palette = context.palette;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: palette.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: palette.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                Icons.filter_alt_outlined,
                size: 18,
                color: palette.primaryFg,
              ),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  'Dashboard PAN Filter',
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 14,
                    color: palette.textPrimary,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 3),
          Text(
            'Choose which PAN shows on the home screen.',
            style: TextStyle(
              fontSize: 12,
              color: palette.textSecondary,
            ),
          ),
          const SizedBox(height: 11),
          Wrap(
            spacing: 7,
            runSpacing: 7,
            children: [
              _PanFilterPill(
                label: 'All PANs (${panState.pans.length})',
                selected: selectedPanId == null,
                onTap: () {
                  ref.read(ipoListProvider.notifier).setPanFilter(null);
                },
              ),
              ...panState.pans.map((pan) {
                final selected = selectedPanId == pan.id;
                final chipLabel =
                    pan.label != null && pan.label!.trim().isNotEmpty
                        ? '${pan.shortLabel} · ${pan.panMasked}'
                        : pan.panMasked;
                return _PanFilterPill(
                  label: chipLabel,
                  selected: selected,
                  onTap: () {
                    final nextId = selected ? null : pan.id;
                    ref.read(ipoListProvider.notifier).setPanFilter(nextId);
                  },
                );
              }),
            ],
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final panState = ref.watch(panProvider);
    final selectedPanId = ref.watch(ipoListProvider).selectedPanId;
    final authUser = ref.watch(authProvider).user;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, result) {
        if (didPop) return;
        if (context.canPop()) {
          context.pop();
        } else {
          context.go('/dashboard');
        }
      },
      child: Scaffold(
        backgroundColor: palette.background,
        appBar: AppBar(
          title: const Text('PANs & Account Settings'),
          leading: IconButton(
            icon: const Icon(Icons.arrow_back_rounded),
            onPressed: () {
              if (context.canPop()) {
                context.pop();
              } else {
                context.go('/dashboard');
              }
            },
          ),
        ),
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Security Info Banner
              Container(
                padding: const EdgeInsets.all(15),
                decoration: BoxDecoration(
                  color: palette.infoLight.withValues(
                    alpha: context.isDarkMode ? 0.9 : 0.65,
                  ),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: palette.accent.withValues(alpha: 0.24),
                  ),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: palette.surface,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Icon(
                        Icons.shield_outlined,
                        color: palette.accent,
                        size: 22,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Multi-PAN Encrypted Storage',
                            style: TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: 14.5,
                              color: palette.primaryFg,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Add multiple PAN cards (family members or HUF) to track IPO applications and allotments together. Each PAN is protected with AES-256-GCM encryption at rest and never logged.',
                            style: TextStyle(
                              fontSize: 12.5,
                              color: palette.textSecondary,
                              height: 1.4,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 22),

              // Dashboard PAN Filter (moved from home screen)
              if (panState.hasPan) ...[
                _buildPanFilterCard(panState, selectedPanId),
                const SizedBox(height: 18),
              ],

              // Saved PAN Cards Header
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Saved PAN Cards (${panState.pans.length})',
                      style: TextStyle(
                        fontSize: 17.5,
                        fontWeight: FontWeight.w800,
                        color: palette.textPrimary,
                        letterSpacing: -0.3,
                        fontFeatures: tabularFigures,
                      ),
                    ),
                  ),
                  if (panState.hasPan)
                    TextButton.icon(
                      onPressed: () {
                        ref
                            .read(refreshJobProvider.notifier)
                            .triggerManualRefresh();
                        context.go('/dashboard');
                      },
                      icon: const Icon(Icons.dashboard_outlined, size: 16),
                      label: const Text('Dashboard'),
                    ),
                ],
              ),
              const SizedBox(height: 10),

              if (panState.isLoading && panState.pans.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 28),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (panState.pans.isEmpty)
                Container(
                  padding: const EdgeInsets.all(24),
                  decoration: BoxDecoration(
                    color: palette.surface,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: palette.border),
                  ),
                  child: Column(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: palette.neutralLight,
                          shape: BoxShape.circle,
                        ),
                        child: Icon(
                          Icons.credit_card_off_outlined,
                          size: 28,
                          color: palette.textSecondary,
                        ),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'No PAN cards added yet',
                        style: TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 15,
                          color: palette.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Add your first PAN card below to begin automated allotment tracking.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 12.5,
                          color: palette.textSecondary,
                        ),
                      ),
                    ],
                  ),
                )
              else
                ...List.generate(
                  panState.pans.length,
                  (i) => _buildSavedPanCard(panState.pans[i], i),
                ),

              const SizedBox(height: 14),

              // Add PAN Form Card
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(18),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          panState.hasPan
                              ? 'Add Another PAN Card'
                              : 'Add Your PAN Card',
                          style: TextStyle(
                            fontSize: 17,
                            fontWeight: FontWeight.w800,
                            color: palette.textPrimary,
                            letterSpacing: -0.3,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Enter a 10-character Indian PAN and an optional label.',
                          style: TextStyle(
                            fontSize: 12.5,
                            color: palette.textSecondary,
                          ),
                        ),
                        const SizedBox(height: 16),

                        TextFormField(
                          controller: _labelController,
                          maxLength: 40,
                          textCapitalization: TextCapitalization.words,
                          textInputAction: TextInputAction.next,
                          decoration: const InputDecoration(
                            labelText: 'Holder Label (Optional)',
                            hintText: 'e.g. Self, Mom, Spouse',
                            prefixIcon: Icon(Icons.badge_outlined, size: 20),
                            counterText: '',
                          ),
                        ),
                        const SizedBox(height: 14),

                        ValueListenableBuilder<TextEditingValue>(
                          valueListenable: _panController,
                          builder: (context, value, _) {
                            final text = value.text.trim().toUpperCase();
                            final isValid = indianPanRegex.hasMatch(text);
                            return TextFormField(
                              controller: _panController,
                              textCapitalization: TextCapitalization.characters,
                              textInputAction: TextInputAction.done,
                              inputFormatters: [UpperCaseTextFormatter()],
                              maxLength: 10,
                              onFieldSubmitted: (_) =>
                                  panState.isLoading ? null : _submitAddPan(),
                              style: const TextStyle(
                                fontWeight: FontWeight.w600,
                                letterSpacing: 1.2,
                                fontFeatures: tabularFigures,
                              ),
                              decoration: InputDecoration(
                                labelText: 'Permanent Account Number (PAN)',
                                hintText: 'ABCDE1234F',
                                prefixIcon: const Icon(
                                  Icons.credit_card_outlined,
                                  size: 20,
                                ),
                                suffixIcon: text.isEmpty
                                    ? null
                                    : isValid
                                    ? Icon(
                                        Icons.check_circle_rounded,
                                        color: palette.success,
                                        size: 20,
                                      )
                                    : Padding(
                                        padding: const EdgeInsets.only(
                                          right: 12,
                                        ),
                                        child: Align(
                                          widthFactor: 1,
                                          alignment: Alignment.centerRight,
                                          child: Text(
                                            '${text.length}/10',
                                            style: TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                              color: palette.textTertiary,
                                              fontFeatures: tabularFigures,
                                            ),
                                          ),
                                        ),
                                      ),
                                counterText: '',
                              ),
                              validator: (val) {
                                if (val == null || val.trim().isEmpty) {
                                  return 'PAN is required';
                                }
                                if (!indianPanRegex
                                    .hasMatch(val.trim().toUpperCase())) {
                                  return 'Expected format: 5 letters, 4 digits, 1 letter';
                                }
                                return null;
                              },
                            );
                          },
                        ),
                        const SizedBox(height: 14),

                        // Tappable Consent Card
                        Material(
                          color: _consentChecked
                              ? palette.infoLight.withValues(
                                  alpha: context.isDarkMode ? 0.85 : 0.45,
                                )
                              : palette.surfaceSubtle,
                          borderRadius: BorderRadius.circular(12),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(12),
                            onTap: () => setState(
                              () => _consentChecked = !_consentChecked,
                            ),
                            child: Container(
                              padding: const EdgeInsets.fromLTRB(4, 6, 12, 6),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(
                                  color: _consentChecked
                                      ? palette.accent.withValues(alpha: 0.45)
                                      : palette.border,
                                ),
                              ),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.center,
                                children: [
                                  Checkbox(
                                    value: _consentChecked,
                                    activeColor: palette.primaryButtonBg,
                                    onChanged: (val) {
                                      setState(() {
                                        _consentChecked = val ?? false;
                                      });
                                    },
                                  ),
                                  Expanded(
                                    child: Text(
                                      'I explicitly consent to storing this PAN securely to check and display IPO allotment status from official registrars.',
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: palette.textPrimary,
                                        height: 1.35,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 18),

                        ElevatedButton.icon(
                          onPressed: panState.isLoading ? null : _submitAddPan,
                          icon: panState.isLoading
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: Colors.white,
                                  ),
                                )
                              : const Icon(Icons.add_card_rounded, size: 19),
                          label: Text(
                            panState.isLoading
                                ? 'Saving...'
                                : 'Add PAN Securely',
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 18),

              // Notifications Settings Card
              _buildNotificationsCard(),
              const SizedBox(height: 18),

              // Account & Session Card
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Account & Session',
                        style: TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 15,
                          color: palette.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 12),
                      if (authUser != null) ...[
                        Row(
                          children: [
                            Container(
                              width: 42,
                              height: 42,
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: palette.primaryFg.withValues(
                                  alpha: 0.14,
                                ),
                                shape: BoxShape.circle,
                              ),
                              child: Text(
                                ((authUser.fullName?.trim().isNotEmpty == true
                                            ? authUser.fullName!.trim()
                                            : authUser.email)[0])
                                    .toUpperCase(),
                                style: TextStyle(
                                  color: palette.primaryFg,
                                  fontWeight: FontWeight.w800,
                                  fontSize: 16,
                                ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if (authUser.fullName?.trim().isNotEmpty ==
                                      true)
                                    Text(
                                      authUser.fullName!.trim(),
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                        fontSize: 14,
                                        color: palette.textPrimary,
                                      ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  Text(
                                    authUser.email,
                                    style: TextStyle(
                                      fontSize: 13,
                                      color: palette.textSecondary,
                                    ),
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                      ],
                      SizedBox(
                        width: double.infinity,
                        child: OutlinedButton.icon(
                          style: OutlinedButton.styleFrom(
                            foregroundColor: palette.error,
                            side: BorderSide(
                              color: palette.error.withValues(alpha: 0.45),
                            ),
                          ),
                          onPressed: () {
                            showDialog<void>(
                              context: context,
                              builder: (ctx) {
                                final dialogPalette = ctx.palette;
                                return AlertDialog(
                                  title: Row(
                                    children: [
                                      Container(
                                        padding: const EdgeInsets.all(8),
                                        decoration: BoxDecoration(
                                          color: dialogPalette.errorLight,
                                          borderRadius: BorderRadius.circular(
                                            10,
                                          ),
                                        ),
                                        child: Icon(
                                          Icons.logout_rounded,
                                          color: dialogPalette.error,
                                          size: 20,
                                        ),
                                      ),
                                      const SizedBox(width: 10),
                                      const Expanded(child: Text('Sign Out?')),
                                    ],
                                  ),
                                  content: const Text(
                                    'Are you sure you want to sign out of your account?',
                                  ),
                                  actions: [
                                    TextButton(
                                      onPressed: () => Navigator.of(ctx).pop(),
                                      child: const Text('Cancel'),
                                    ),
                                    ElevatedButton(
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: AppColors.error,
                                        minimumSize: const Size(0, 42),
                                      ),
                                      onPressed: () async {
                                        Navigator.of(ctx).pop();
                                        await ref
                                            .read(authProvider.notifier)
                                            .logout();
                                        if (context.mounted) {
                                          context.go('/login');
                                        }
                                      },
                                      child: const Text('Sign Out'),
                                    ),
                                  ],
                                );
                              },
                            );
                          },
                          icon: const Icon(Icons.logout_rounded, size: 18),
                          label: const Text('Log Out'),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 24),
            ],
          ),
        ),
      ),
    );
  }
}

class _EditPanLabelDialog extends StatefulWidget {
  final String initialLabel;
  final Future<void> Function(String nextLabel) onSave;

  const _EditPanLabelDialog({
    required this.initialLabel,
    required this.onSave,
  });

  @override
  State<_EditPanLabelDialog> createState() => _EditPanLabelDialogState();
}

class _EditPanLabelDialogState extends State<_EditPanLabelDialog> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.initialLabel);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _save() {
    final nextLabel = _controller.text.trim();
    Navigator.of(context).pop();
    widget.onSave(nextLabel);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Edit PAN Label'),
      content: TextField(
        controller: _controller,
        maxLength: 40,
        autofocus: true,
        textCapitalization: TextCapitalization.words,
        textInputAction: TextInputAction.done,
        onSubmitted: (_) => _save(),
        decoration: const InputDecoration(
          labelText: 'Holder Name / Label',
          hintText: 'e.g. Self, Mom, Spouse',
          prefixIcon: Icon(Icons.badge_outlined, size: 20),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        ElevatedButton(
          style: ElevatedButton.styleFrom(minimumSize: const Size(0, 42)),
          onPressed: _save,
          child: const Text('Save'),
        ),
      ],
    );
  }
}

class _PanFilterPill extends StatelessWidget {
  final String label;
  final bool selected;
  final VoidCallback onTap;

  const _PanFilterPill({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Material(
      color: selected ? palette.primaryButtonBg : palette.surfaceSubtle,
      borderRadius: BorderRadius.circular(20),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(20),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6.5),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            border: Border.all(
              color: selected ? palette.primaryButtonBg : palette.border,
            ),
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w600,
              color: selected ? Colors.white : palette.textPrimary,
              fontFeatures: tabularFigures,
            ),
          ),
        ),
      ),
    );
  }
}
