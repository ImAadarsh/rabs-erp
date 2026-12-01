import 'dart:io';

import 'package:path_provider/path_provider.dart';
import 'package:url_launcher/url_launcher.dart';

/// Saves [bytes] as [filename] and opens it with the OS viewer.
/// Returns a user-facing confirmation string.
Future<String> saveAndOpenPdf(List<int> bytes, String filename) async {
  final dir = await getApplicationDocumentsDirectory();
  final safeName = filename.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
  final file = File('${dir.path}/$safeName');
  await file.writeAsBytes(bytes, flush: true);
  await launchUrl(Uri.file(file.path), mode: LaunchMode.externalApplication);
  return 'Saved to ${file.path}';
}
