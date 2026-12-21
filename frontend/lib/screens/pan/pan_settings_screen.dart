import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/constants/app_colors.dart';
import '../../core/models/pan_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/pan_provider.dart';
import '../../providers/ipo_provider.dart';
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
  final _formKey = GlobalKey<FormState>();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(panProvider.notifier).fetchSavedPans();
    });
  }

  @override
  void dispose() {
    _panController.dispose();
    _labelController.dispose();
    super.dispose();
  }

  Future<void> _submitAddPan() async {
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
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Saved PAN?'),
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
              foregroundColor: Colors.white,
            ),
            onPressed: () async {
              Navigator.of(ctx).pop();
              final success = await ref.read(panProvider.notifier).deletePan(pan.id);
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
                    backgroundColor: AppColors.neutral,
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
      ),
    );
  }

  Widget _buildSavedPanCard(SavedPanModel pan, int index) {
    final title = (pan.label != null && pan.label!.trim().isNotEmpty)
        ? pan.label!.trim()
        : 'PAN Card #${index + 1}';

    return Card(
      elevation: 0,
      margin: const EdgeInsets.only(bottom: 12),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: const BorderSide(color: AppColors.border),
      ),
      color: Colors.white,
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Row(
                    children: [
                      Flexible(
                        child: Text(
                          title,
                          style: const TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.bold,
                            color: AppColors.textPrimary,
                          ),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.success.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: const Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.check_circle,
                              size: 12,
                              color: AppColors.success,
                            ),
                            SizedBox(width: 4),
                            Text(
                              'ACTIVE',
                              style: TextStyle(
                                color: AppColors.success,
                                fontSize: 10,
                                fontWeight: FontWeight.bold,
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
                  icon: const Icon(
                    Icons.edit_outlined,
                    size: 19,
                    color: AppColors.textSecondary,
                  ),
                  onPressed: () => _showEditLabelDialog(pan),
                ),
                IconButton(
                  tooltip: 'Delete PAN',
                  icon: const Icon(
                    Icons.delete_outline,
                    size: 20,
                    color: AppColors.error,
                  ),
                  onPressed: () => _showDeleteDialog(pan),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              pan.panMasked,
              style: const TextStyle(
                fontSize: 22,
                letterSpacing: 2.5,
                fontWeight: FontWeight.bold,
                color: AppColors.textPrimary,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              'Stored securely • Consent granted${pan.checksCount > 0 ? ' • ${pan.checksCount} tracked IPO${pan.checksCount == 1 ? '' : 's'}' : ''}',
              style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final panState = ref.watch(panProvider);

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
        backgroundColor: AppColors.background,
        appBar: AppBar(
          title: const Text('PANs & Account Settings'),
          backgroundColor: AppColors.primary,
          foregroundColor: Colors.white,
          leading: IconButton(
            icon: const Icon(Icons.arrow_back),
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
          padding: const EdgeInsets.all(20.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Informational Card
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.blue.shade50,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: Colors.blue.shade200),
                ),
                child: const Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(
                      Icons.shield_outlined,
                      color: AppColors.accent,
                      size: 28,
                    ),
                    SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Multi-PAN Encrypted Storage',
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 15,
                              color: AppColors.primary,
                            ),
                          ),
                          SizedBox(height: 4),
                          Text(
                            'Add and manage multiple PAN cards (e.g. family members or HUF) to track IPO applications and allotments together. Each PAN is protected with authenticated AES-256-GCM encryption at rest and never logged.',
                            style: TextStyle(
                              fontSize: 13,
                              color: AppColors.textSecondary,
                              height: 1.4,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 24),

              // Saved PAN Cards List
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Saved PAN Cards (${panState.pans.length})',
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.bold,
                      color: AppColors.textPrimary,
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
                      label: const Text('View Dashboard'),
                    ),
                ],
              ),
              const SizedBox(height: 10),

              if (panState.isLoading && panState.pans.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 20),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (panState.pans.isEmpty)
                Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: const Column(
                    children: [
                      Icon(
                        Icons.credit_card_off_outlined,
                        size: 36,
                        color: AppColors.textSecondary,
                      ),
                      SizedBox(height: 10),
                      Text(
                        'No PAN cards added yet',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 15,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      SizedBox(height: 4),
                      Text(
                        'Add your first PAN card below to begin automated allotment tracking.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 13,
                          color: AppColors.textSecondary,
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

              const SizedBox(height: 24),
              Text(
                panState.hasPan ? 'Add Another PAN Card' : 'Add Your PAN Card',
                style: const TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.bold,
                  color: AppColors.textPrimary,
                ),
              ),
              const SizedBox(height: 6),
              const Text(
                'Enter a 10-character Indian PAN and an optional label to identify whose PAN it is.',
                style: TextStyle(fontSize: 13, color: AppColors.textSecondary),
              ),
              const SizedBox(height: 16),

              // Add PAN Form
              Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    TextFormField(
                      controller: _labelController,
                      maxLength: 40,
                      textCapitalization: TextCapitalization.words,
                      decoration: InputDecoration(
                        labelText: 'Holder Label (Optional)',
                        hintText: 'e.g. Self, Mom, Spouse',
                        prefixIcon: const Icon(Icons.badge_outlined),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                        filled: true,
                        fillColor: Colors.white,
                        counterText: '',
                      ),
                    ),
                    const SizedBox(height: 14),

                    TextFormField(
                      controller: _panController,
                      textCapitalization: TextCapitalization.characters,
                      maxLength: 10,
                      decoration: InputDecoration(
                        labelText: 'Permanent Account Number (PAN)',
                        hintText: 'e.g. ABCDE1234F',
                        prefixIcon: const Icon(Icons.credit_card_outlined),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                        filled: true,
                        fillColor: Colors.white,
                        counterText: '',
                      ),
                      validator: (val) {
                        if (val == null || val.trim().isEmpty) {
                          return 'PAN is required';
                        }
                        final regex = RegExp(
                          r'^[A-Z]{5}[0-9]{4}[A-Z]{1}$',
                          caseSensitive: false,
                        );
                        if (!regex.hasMatch(val.trim())) {
                          return 'Invalid PAN format. Expected: 5 letters, 4 digits, 1 letter';
                        }
                        return null;
                      },
                    ),
                    const SizedBox(height: 16),

                    // Consent Checkbox
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Checkbox(
                            value: _consentChecked,
                            activeColor: AppColors.accent,
                            onChanged: (val) {
                              setState(() {
                                _consentChecked = val ?? false;
                              });
                            },
                          ),
                          Expanded(
                            child: GestureDetector(
                              onTap: () {
                                setState(() {
                                  _consentChecked = !_consentChecked;
                                });
                              },
                              child: const Padding(
                                padding: EdgeInsets.only(top: 8.0, right: 8.0),
                                child: Text(
                                  'I explicitly consent to storing this PAN securely to check and display IPO allotment status from official registrars.',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: AppColors.textPrimary,
                                    height: 1.3,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),

                    ElevatedButton.icon(
                      onPressed: panState.isLoading ? null : _submitAddPan,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 16),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                      icon: panState.isLoading
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Icon(Icons.add_card),
                      label: Text(
                        panState.isLoading ? 'Saving...' : 'Add PAN Securely',
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                  ],
                ),
              ),

              const SizedBox(height: 28),

              // Account & Session Section
              Card(
                elevation: 0,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                  side: const BorderSide(color: AppColors.border),
                ),
                color: Colors.white,
                child: Padding(
                  padding: const EdgeInsets.all(16.0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Account & Session',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 14,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 8),
                      if (ref.watch(authProvider).user?.email != null) ...[
                        Row(
                          children: [
                            const Icon(
                              Icons.email_outlined,
                              size: 16,
                              color: AppColors.textSecondary,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                ref.watch(authProvider).user!.email,
                                style: const TextStyle(
                                  fontSize: 13,
                                  color: AppColors.textSecondary,
                                ),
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
                            foregroundColor: AppColors.error,
                            side: const BorderSide(color: AppColors.error),
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(8),
                            ),
                          ),
                          onPressed: () {
                            showDialog(
                              context: context,
                              builder: (ctx) => AlertDialog(
                                title: const Text('Sign Out?'),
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
                                      foregroundColor: Colors.white,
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
                              ),
                            );
                          },
                          icon: const Icon(Icons.logout, size: 18),
                          label: const Text(
                            'Log Out',
                            style: TextStyle(fontWeight: FontWeight.bold),
                          ),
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

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Edit PAN Label'),
      content: TextField(
        controller: _controller,
        maxLength: 40,
        autofocus: true,
        decoration: InputDecoration(
          labelText: 'Holder Name / Label',
          hintText: 'e.g. Self, Mom, Spouse',
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        ElevatedButton(
          style: ElevatedButton.styleFrom(
            backgroundColor: AppColors.primary,
            foregroundColor: Colors.white,
          ),
          onPressed: () {
            final nextLabel = _controller.text.trim();
            Navigator.of(context).pop();
            widget.onSave(nextLabel);
          },
          child: const Text('Save'),
        ),
      ],
    );
  }
}
