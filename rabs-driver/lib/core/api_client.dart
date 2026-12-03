import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'config.dart';

class ApiException implements Exception {
  ApiException(this.message, {this.status});
  final String message;
  final int? status;

  @override
  String toString() => message;
}

/// Small HTTP client for the driver app: bearer token + 401 refresh-and-retry.
class ApiClient {
  ApiClient._();
  static final ApiClient instance = ApiClient._();

  static const _storage = FlutterSecureStorage();

  final Dio dio = Dio(
    BaseOptions(
      baseUrl: AppConfig.apiBase,
      connectTimeout: const Duration(seconds: 20),
      receiveTimeout: const Duration(seconds: 45),
    ),
  );

  String? accessToken;
  String? refreshToken;

  /// Called by the caller whenever auth state changes (e.g. forced logout).
  void Function()? onUnauthorized;

  Future<void> init() async {
    accessToken = await _storage.read(key: 'rabs_driver_access');
    refreshToken = await _storage.read(key: 'rabs_driver_refresh');

    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          if (accessToken != null) {
            options.headers['Authorization'] = 'Bearer $accessToken';
          }
          handler.next(options);
        },
        onError: (e, handler) async {
          final isAuthRoute = e.requestOptions.path.contains('/api/iam/auth/');
          if (e.response?.statusCode == 401 && !isAuthRoute && refreshToken != null) {
            try {
              final r = await dio.post('/api/iam/auth/refresh', data: {'refreshToken': refreshToken});
              accessToken = r.data['accessToken'] as String?;
              await _storage.write(key: 'rabs_driver_access', value: accessToken);
              final opts = e.requestOptions;
              opts.headers['Authorization'] = 'Bearer $accessToken';
              final clone = await dio.fetch(opts);
              return handler.resolve(clone);
            } catch (_) {
              await clearTokens();
              onUnauthorized?.call();
            }
          }
          handler.next(e);
        },
      ),
    );
  }

  Future<void> saveTokens(String access, String refresh) async {
    accessToken = access;
    refreshToken = refresh;
    await _storage.write(key: 'rabs_driver_access', value: access);
    await _storage.write(key: 'rabs_driver_refresh', value: refresh);
  }

  Future<void> clearTokens() async {
    accessToken = null;
    refreshToken = null;
    await _storage.delete(key: 'rabs_driver_access');
    await _storage.delete(key: 'rabs_driver_refresh');
  }

  /// Returns the parsed JSON body, or `{}` when there is no body.
  Future<dynamic> get(String path, {Map<String, dynamic>? query}) async {
    try {
      final r = await dio.get(path, queryParameters: query);
      return r.data;
    } on DioException catch (e) {
      throw _toError(e);
    }
  }

  Future<dynamic> post(String path, {Object? body}) async {
    try {
      final r = await dio.post(path, data: body);
      return r.data;
    } on DioException catch (e) {
      throw _toError(e);
    }
  }

  Future<dynamic> patch(String path, {Object? body}) async {
    try {
      final r = await dio.patch(path, data: body);
      return r.data;
    } on DioException catch (e) {
      throw _toError(e);
    }
  }

  Future<dynamic> put(String path, {Object? body}) async {
    try {
      final r = await dio.put(path, data: body);
      return r.data;
    } on DioException catch (e) {
      throw _toError(e);
    }
  }

  Future<dynamic> delete(String path) async {
    try {
      final r = await dio.delete(path);
      return r.data;
    } on DioException catch (e) {
      throw _toError(e);
    }
  }

  /// Multipart file upload (proof-of-delivery photos) to /api/driver/upload.
  Future<String> uploadPhoto(List<int> bytes, String filename) async {
    try {
      final form = FormData.fromMap({
        'file': MultipartFile.fromBytes(bytes, filename: filename),
      });
      final r = await dio.post('/api/driver/upload', data: form);
      return r.data['url'] as String;
    } on DioException catch (e) {
      throw _toError(e);
    }
  }

  ApiException _toError(DioException e) {
    final data = e.response?.data;
    if (data is Map && data['error'] is Map && data['error']['message'] != null) {
      return ApiException(data['error']['message'].toString(), status: e.response?.statusCode);
    }
    if (data is Map && data['message'] != null) {
      return ApiException(data['message'].toString(), status: e.response?.statusCode);
    }
    if (data is String) {
      try {
        final m = jsonDecode(data);
        if (m is Map && m['error'] is Map && m['error']['message'] != null) {
          return ApiException(m['error']['message'].toString(), status: e.response?.statusCode);
        }
      } catch (_) {}
    }
    if (e.type == DioExceptionType.connectionTimeout || e.type == DioExceptionType.connectionError) {
      return ApiException('Cannot reach the server. Check your connection.', status: e.response?.statusCode);
    }
    return ApiException(e.message ?? 'Request failed', status: e.response?.statusCode);
  }
}

String errMsg(Object e) => e is ApiException ? e.message : (e.toString());

void debugLog(String msg) {
  if (kDebugMode) debugPrint('[driver] $msg');
}
