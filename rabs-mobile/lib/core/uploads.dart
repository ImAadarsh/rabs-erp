import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:http_parser/http_parser.dart';
import 'package:image_picker/image_picker.dart';

import 'api_client.dart';

/// Multipart field name expected by rabs-api (`multer.array('files')`). Keep in sync with
/// rabs-api/docs/RABS_V2_CONTRACT.md → "Uploads".
const kUploadField = 'files';

/// Server limit per photo (rabs-api: 15 MB). We compress below this on pick.
const kMaxPhotoBytes = 15 * 1024 * 1024;

/// Max photos per request. Large batches are split so proxies / body limits never trip.
const kUploadBatch = 4;

class UploadException implements Exception {
  UploadException(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Pick photos with client-side compression (works on web via canvas, and on iOS/Android).
/// Large camera photos are scaled to max 1920px and re-encoded at 80% so uploads are fast
/// and always under the server limit.
Future<List<XFile>> pickPhotos({bool camera = false, int limit = 12}) async {
  final picker = ImagePicker();
  if (camera) {
    final f = await picker.pickImage(source: ImageSource.camera, maxWidth: 1920, maxHeight: 1920, imageQuality: 80);
    return f == null ? [] : [f];
  }
  final files = await picker.pickMultiImage(maxWidth: 1920, maxHeight: 1920, imageQuality: 80, limit: limit);
  return files;
}

/// Sniff the real image type from bytes. Browsers hand us blob names with no extension,
/// so name/mime from the picker cannot be trusted.
({String mime, String ext})? sniffImage(Uint8List b) {
  if (b.length < 12) return null;
  if (b[0] == 0xFF && b[1] == 0xD8) return (mime: 'image/jpeg', ext: 'jpg');
  if (b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47) return (mime: 'image/png', ext: 'png');
  if (b[0] == 0x47 && b[1] == 0x49 && b[2] == 0x46) return (mime: 'image/gif', ext: 'gif');
  if (b[0] == 0x52 && b[1] == 0x49 && b[2] == 0x46 && b[3] == 0x46 && b[8] == 0x57 && b[9] == 0x45 && b[10] == 0x42 && b[11] == 0x50) {
    return (mime: 'image/webp', ext: 'webp');
  }
  // HEIC / HEIF (iPhone originals)
  if (b[4] == 0x66 && b[5] == 0x74 && b[6] == 0x79 && b[7] == 0x70) return (mime: 'image/heic', ext: 'heic');
  return null;
}

/// Build a multipart part from picked bytes (never touches dart:io paths, so it works on web).
Future<MultipartFile> toMultipart(XFile f, {int index = 0}) async {
  final bytes = await f.readAsBytes();
  if (bytes.isEmpty) throw UploadException('That photo is empty — please pick it again.');
  if (bytes.length > kMaxPhotoBytes) {
    throw UploadException('“${_shortName(f.name)}” is over 15 MB. Take it again at a lower resolution.');
  }
  final sniffed = sniffImage(bytes);
  var mime = sniffed?.mime ?? (f.mimeType != null && f.mimeType!.startsWith('image/') ? f.mimeType! : 'image/jpeg');
  var ext = sniffed?.ext ?? (mime.split('/').last.replaceAll('jpeg', 'jpg'));
  var name = f.name.trim();
  final hasExt = RegExp(r'\.(jpe?g|png|gif|webp|heic|heif)$', caseSensitive: false).hasMatch(name);
  if (name.isEmpty || !hasExt) {
    name = 'photo-${DateTime.now().millisecondsSinceEpoch}-$index.$ext';
  }
  // Strip odd characters (blob: urls, spaces) the server may reject.
  name = name.replaceAll(RegExp(r'[^A-Za-z0-9._-]'), '_');
  final parts = mime.split('/');
  return MultipartFile.fromBytes(
    bytes,
    filename: name,
    contentType: MediaType(parts.first, parts.length > 1 ? parts[1] : 'jpeg'),
  );
}

String _shortName(String n) => n.length > 24 ? '${n.substring(0, 21)}…' : n;

/// Uploads photos in small batches. [onProgress] gets (filesDone, filesTotal, batchFraction 0..1).
/// Returns number of files uploaded. Throws [ApiException] / [UploadException] with a user-friendly message.
Future<int> uploadPhotos(
  Dio dio,
  String path,
  List<XFile> files, {
  Map<String, dynamic>? fields,
  void Function(int done, int total, double fraction)? onProgress,
}) async {
  if (files.isEmpty) return 0;
  var done = 0;
  final total = files.length;
  for (var start = 0; start < files.length; start += kUploadBatch) {
    final end = (start + kUploadBatch).clamp(0, files.length);
    final parts = <MultipartFile>[];
    for (var i = start; i < end; i++) {
      parts.add(await toMultipart(files[i], index: i));
    }
    await dio.rabsUpload(
      path,
      parts,
      fields: fields,
      onProgress: (sent, all) => onProgress?.call(done, total, all <= 0 ? 0 : sent / all),
    );
    done += parts.length;
    onProgress?.call(done, total, 1);
  }
  return done;
}
