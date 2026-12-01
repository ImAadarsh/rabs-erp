import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'config.dart';
import 'auth_state.dart';

final dioProvider = Provider<Dio>((ref) {
  final dio = Dio(BaseOptions(
    baseUrl: AppConfig.apiBase,
    connectTimeout: const Duration(seconds: 20),
    receiveTimeout: const Duration(seconds: 45),
    headers: {'Accept': 'application/json'},
  ));

  dio.interceptors.add(InterceptorsWrapper(
    onRequest: (options, handler) {
      final auth = ref.read(authProvider);
      final token = auth.accessToken;
      if (token != null && token.isNotEmpty) {
        options.headers['Authorization'] = 'Bearer $token';
      }
      handler.next(options);
    },
    onError: (err, handler) async {
      if (err.response?.statusCode == 401) {
        final refreshed = await ref.read(authProvider.notifier).tryRefresh();
        if (refreshed) {
          final req = err.requestOptions;
          req.headers['Authorization'] = 'Bearer ${ref.read(authProvider).accessToken}';
          try {
            if (req.data is FormData) req.data = (req.data as FormData).clone();
            final clone = await dio.fetch(req);
            return handler.resolve(clone);
          } catch (_) {}
        }
      }
      handler.next(err);
    },
  ));

  return dio;
});

class ApiException implements Exception {
  ApiException(this.message, {this.status});
  final String message;
  final int? status;
  @override
  String toString() => message;
}

String apiErrorMessage(Object e, [String fallback = 'Something went wrong. Please try again.']) {
  if (e is ApiException) return e.message;
  if (e is DioException) {
    final data = e.response?.data;
    if (data is Map) {
      final err = data['error'];
      if (err is Map && err['message'] != null) return err['message'].toString();
      if (err is String && err.trim().isNotEmpty) return err;
      if (data['message'] is String && (data['message'] as String).trim().isNotEmpty) return data['message'] as String;
    }
    final status = e.response?.statusCode;
    switch (status) {
      case 400:
        return 'The server could not accept that — please check the details and try again.';
      case 401:
        return 'Your session has expired — please sign in again.';
      case 403:
        return 'You do not have permission to do that.';
      case 404:
        return 'That is not available yet — please refresh and try again.';
      case 408:
        return 'The request timed out — please try again.';
      case 413:
        return 'That file is too large to upload. Try a smaller photo.';
      case 415:
        return 'That file type is not supported. Use a JPG or PNG photo.';
      case 429:
        return 'Too many attempts — wait a moment and try again.';
    }
    if (status != null && status >= 500) return 'The server had a problem. Please try again in a moment.';
    switch (e.type) {
      case DioExceptionType.connectionError:
      case DioExceptionType.connectionTimeout:
        return 'Cannot reach the server — check your connection.';
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
        return 'The upload took too long — check your connection and try again.';
      case DioExceptionType.cancel:
        return 'Cancelled.';
      default:
        break;
    }
  }
  return fallback;
}

extension RabsDio on Dio {
  Future<dynamic> rabsGet(String path, {Map<String, dynamic>? query}) async {
    try {
      final r = await get('/api/rabs$path', queryParameters: query);
      return r.data;
    } on DioException catch (e) {
      throw ApiException(apiErrorMessage(e), status: e.response?.statusCode);
    }
  }

  Future<List<int>> rabsGetBytes(String path, {Map<String, dynamic>? query}) async {
    try {
      final r = await get<List<int>>(
        '/api/rabs$path',
        queryParameters: query,
        options: Options(responseType: ResponseType.bytes),
      );
      return r.data ?? const [];
    } on DioException catch (e) {
      throw ApiException(apiErrorMessage(e), status: e.response?.statusCode);
    }
  }

  Future<dynamic> rabsPost(String path, {Object? data}) async {
    try {
      final r = await post('/api/rabs$path', data: data ?? {});
      return r.data;
    } on DioException catch (e) {
      throw ApiException(apiErrorMessage(e), status: e.response?.statusCode);
    }
  }

  Future<dynamic> rabsPut(String path, {Object? data}) async {
    try {
      final r = await put('/api/rabs$path', data: data ?? {});
      return r.data;
    } on DioException catch (e) {
      throw ApiException(apiErrorMessage(e), status: e.response?.statusCode);
    }
  }

  Future<dynamic> rabsPatch(String path, {Object? data}) async {
    try {
      final r = await patch('/api/rabs$path', data: data ?? {});
      return r.data;
    } on DioException catch (e) {
      throw ApiException(apiErrorMessage(e), status: e.response?.statusCode);
    }
  }

  Future<dynamic> rabsUpload(
    String path,
    List<MultipartFile> files, {
    Map<String, dynamic>? fields,
    void Function(int sent, int total)? onProgress,
    String fieldName = 'files',
  }) async {
    try {
      final form = FormData();
      for (final f in files) {
        form.files.add(MapEntry(fieldName, f));
      }
      fields?.forEach((k, v) => form.fields.add(MapEntry(k, v.toString())));
      final r = await post(
        '/api/rabs$path',
        data: form,
        onSendProgress: onProgress,
        options: Options(sendTimeout: const Duration(minutes: 3), receiveTimeout: const Duration(minutes: 2)),
      );
      return r.data;
    } on DioException catch (e) {
      throw ApiException(apiErrorMessage(e, 'Photo upload failed. Please try again.'), status: e.response?.statusCode);
    }
  }

  Future<dynamic> rabsDelete(String path) async {
    try {
      final r = await delete('/api/rabs$path');
      return r.data;
    } on DioException catch (e) {
      throw ApiException(apiErrorMessage(e), status: e.response?.statusCode);
    }
  }

  /// GET that returns [fallback] when the endpoint is not deployed yet (404/405/501) —
  /// used for newer API pieces so the app degrades instead of showing an error.
  Future<dynamic> rabsGetOr(String path, dynamic fallback, {Map<String, dynamic>? query}) async {
    try {
      return await rabsGet(path, query: query);
    } on ApiException catch (e) {
      if (e.status == 404 || e.status == 405 || e.status == 501) return fallback;
      rethrow;
    }
  }

  Future<dynamic> portalGet(String path, {Map<String, dynamic>? query}) async {
    try {
      final r = await get('/api/rabs/portal$path', queryParameters: query);
      return r.data;
    } on DioException catch (e) {
      throw ApiException(apiErrorMessage(e), status: e.response?.statusCode);
    }
  }

  Future<dynamic> portalGetOr(String path, dynamic fallback, {Map<String, dynamic>? query}) async {
    try {
      return await portalGet(path, query: query);
    } on ApiException catch (e) {
      if (e.status == 404 || e.status == 405 || e.status == 501) return fallback;
      rethrow;
    }
  }

  Future<dynamic> portalPatch(String path, {Object? data}) async {
    try {
      final r = await patch('/api/rabs/portal$path', data: data ?? {});
      return r.data;
    } on DioException catch (e) {
      throw ApiException(apiErrorMessage(e), status: e.response?.statusCode);
    }
  }

  Future<dynamic> portalPost(String path, {Object? data}) async {
    try {
      final r = await post('/api/rabs/portal$path', data: data ?? {});
      return r.data;
    } on DioException catch (e) {
      throw ApiException(apiErrorMessage(e), status: e.response?.statusCode);
    }
  }
}
