enum NotificationTypeEnum {
  allotted,
  notAllotted,
  mixed,
  test,
}

NotificationTypeEnum parseNotificationType(String? raw) {
  switch ((raw ?? '').toUpperCase()) {
    case 'ALLOTMENT_ALLOTTED':
      return NotificationTypeEnum.allotted;
    case 'ALLOTMENT_NOT_ALLOTTED':
      return NotificationTypeEnum.notAllotted;
    case 'ALLOTMENT_MIXED':
      return NotificationTypeEnum.mixed;
    case 'TEST':
    default:
      return NotificationTypeEnum.test;
  }
}

class NotificationItemModel {
  final String id;
  final String? ipoId;
  final NotificationTypeEnum type;
  final String title;
  final String body;
  final Map<String, dynamic> data;
  final DateTime? readAt;
  final String pushStatus;
  final String emailStatus;
  final DateTime createdAt;

  const NotificationItemModel({
    required this.id,
    this.ipoId,
    required this.type,
    required this.title,
    required this.body,
    this.data = const {},
    this.readAt,
    required this.pushStatus,
    required this.emailStatus,
    required this.createdAt,
  });

  bool get isUnread => readAt == null;

  String? get targetRoute {
    final route = data['route'];
    if (route is String && route.startsWith('/')) {
      return route;
    }
    if (ipoId != null && ipoId!.isNotEmpty) {
      return '/ipo/$ipoId';
    }
    return null;
  }

  NotificationItemModel copyWith({DateTime? readAt}) {
    return NotificationItemModel(
      id: id,
      ipoId: ipoId,
      type: type,
      title: title,
      body: body,
      data: data,
      readAt: readAt ?? this.readAt,
      pushStatus: pushStatus,
      emailStatus: emailStatus,
      createdAt: createdAt,
    );
  }

  factory NotificationItemModel.fromJson(Map<String, dynamic> json) {
    final rawData = json['data'];
    return NotificationItemModel(
      id: json['id'] as String,
      ipoId: json['ipoId'] as String?,
      type: parseNotificationType(json['type'] as String?),
      title: json['title'] as String? ?? 'Notification',
      body: json['body'] as String? ?? '',
      data: rawData is Map<String, dynamic> ? rawData : const {},
      readAt: json['readAt'] is String
          ? DateTime.tryParse(json['readAt'] as String)
          : null,
      pushStatus: json['pushStatus'] as String? ?? 'PENDING',
      emailStatus: json['emailStatus'] as String? ?? 'PENDING',
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ??
          DateTime.now(),
    );
  }
}

class NotificationPreferencesModel {
  final bool pushNotificationsEnabled;
  final bool emailNotificationsEnabled;
  final bool pushConfigured;
  final bool emailConfigured;
  final int activeDeviceCount;

  const NotificationPreferencesModel({
    this.pushNotificationsEnabled = true,
    this.emailNotificationsEnabled = false,
    this.pushConfigured = false,
    this.emailConfigured = false,
    this.activeDeviceCount = 0,
  });

  factory NotificationPreferencesModel.fromJson(Map<String, dynamic> json) {
    return NotificationPreferencesModel(
      pushNotificationsEnabled:
          json['pushNotificationsEnabled'] as bool? ?? true,
      emailNotificationsEnabled:
          json['emailNotificationsEnabled'] as bool? ?? false,
      pushConfigured: json['pushConfigured'] as bool? ?? false,
      emailConfigured: json['emailConfigured'] as bool? ?? false,
      activeDeviceCount: (json['activeDeviceCount'] as num?)?.toInt() ?? 0,
    );
  }
}
