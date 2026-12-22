import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:dio/dio.dart';
import 'account_session_provider.dart';
import '../core/api/api_client.dart';
import '../core/constants/api_constants.dart';
import '../core/models/pan_model.dart';

class PanState {
  final bool isLoading;
  final List<SavedPanModel> pans;
  final String? errorMessage;
  final bool isDuplicatePan;

  PanState({
    required this.isLoading,
    this.pans = const [],
    this.errorMessage,
    this.isDuplicatePan = false,
  });

  bool get hasPan => pans.isNotEmpty;
  int get panCount => pans.length;

  factory PanState.initial() => PanState(isLoading: false, pans: const []);

  PanState copyWith({
    bool? isLoading,
    List<SavedPanModel>? pans,
    String? errorMessage,
    bool? isDuplicatePan,
  }) {
    return PanState(
      isLoading: isLoading ?? this.isLoading,
      pans: pans ?? this.pans,
      errorMessage: errorMessage,
      isDuplicatePan: isDuplicatePan ?? this.isDuplicatePan,
    );
  }
}

class PanNotifier extends Notifier<PanState> {
  final ApiClient _apiClient = ApiClient();

  @override
  PanState build() {
    ref.watch(accountSessionProvider);
    return PanState.initial();
  }

  bool _isCurrent(AccountSession session) =>
      ref.mounted && identical(ref.read(accountSessionProvider), session);

  Future<void> fetchSavedPans() async {
    final session = ref.read(accountSessionProvider);
    if (session.userId == null) return;
    state = state.copyWith(isLoading: true, errorMessage: null);
    try {
      final res = await _apiClient.dio.get(ApiConstants.pan);
      if (!_isCurrent(session)) return;
      final pansJson = res.data['pans'] as List?;
      final List<SavedPanModel> pans;
      if (pansJson != null) {
        pans = pansJson
            .map((p) => SavedPanModel.fromJson(p as Map<String, dynamic>))
            .toList();
      } else if (res.data['pan'] != null) {
        pans = [
          SavedPanModel.fromJson(res.data['pan'] as Map<String, dynamic>),
        ];
      } else {
        pans = const [];
      }

      state = state.copyWith(
        isLoading: false,
        pans: pans,
        isDuplicatePan: false,
      );
    } catch (e) {
      if (!_isCurrent(session)) return;
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Failed to fetch saved PANs',
      );
    }
  }

  Future<bool> addPan({
    required String pan,
    required bool consent,
    String? label,
  }) async {
    final session = ref.read(accountSessionProvider);
    if (session.userId == null) return false;
    state = state.copyWith(
      isLoading: true,
      errorMessage: null,
      isDuplicatePan: false,
    );
    try {
      final cleanLabel = label?.trim();
      final res = await _apiClient.dio.post(
        ApiConstants.pan,
        data: {
          'pan': pan.trim().toUpperCase(),
          'consent': consent,
          if (cleanLabel != null && cleanLabel.isNotEmpty) 'label': cleanLabel,
        },
      );
      if (!_isCurrent(session)) return false;
      final panModel =
          SavedPanModel.fromJson(res.data['pan'] as Map<String, dynamic>);
      state = state.copyWith(
        isLoading: false,
        pans: [...state.pans, panModel],
        isDuplicatePan: false,
      );
      return true;
    } on DioException catch (e) {
      if (!_isCurrent(session)) return false;
      if (e.response?.statusCode == 409) {
        state = state.copyWith(
          isLoading: false,
          isDuplicatePan: true,
          errorMessage: 'This PAN card is already added to your account.',
        );
        return false;
      }
      final msg = e.response?.data?['message'] ?? 'Failed to add PAN';
      state = state.copyWith(
        isLoading: false,
        errorMessage: msg is List ? msg.join(', ') : msg.toString(),
      );
      return false;
    } catch (e) {
      if (!_isCurrent(session)) return false;
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Unexpected error adding PAN',
      );
      return false;
    }
  }

  Future<bool> updatePanLabel({
    required String panId,
    String? label,
  }) async {
    final session = ref.read(accountSessionProvider);
    if (session.userId == null) return false;
    state = state.copyWith(isLoading: true, errorMessage: null);
    try {
      final res = await _apiClient.dio.patch(
        '${ApiConstants.pan}/$panId',
        data: {'label': label?.trim() ?? ''},
      );
      if (!_isCurrent(session)) return false;
      final updated =
          SavedPanModel.fromJson(res.data['pan'] as Map<String, dynamic>);
      state = state.copyWith(
        isLoading: false,
        pans: state.pans
            .map((p) => p.id == panId ? updated : p)
            .toList(),
      );
      return true;
    } catch (e) {
      if (!_isCurrent(session)) return false;
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Failed to update PAN label',
      );
      return false;
    }
  }

  Future<bool> deletePan(String panId) async {
    final session = ref.read(accountSessionProvider);
    if (session.userId == null) return false;
    state = state.copyWith(isLoading: true, errorMessage: null);
    try {
      await _apiClient.dio.delete('${ApiConstants.pan}/$panId');
      if (!_isCurrent(session)) return false;
      final remaining = state.pans.where((p) => p.id != panId).toList();
      state = state.copyWith(
        isLoading: false,
        pans: remaining,
      );
      return true;
    } catch (e) {
      if (!_isCurrent(session)) return false;
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Failed to delete PAN',
      );
      return false;
    }
  }
}

final panProvider = NotifierProvider<PanNotifier, PanState>(PanNotifier.new);
