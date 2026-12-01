-- The bucket accepts only the file types the app takes: spreadsheets, Word documents and PDFs.
-- The server labels each upload with its type (UPLOAD_TYPES in src/lib/platform/workspace.ts), so
-- deploy that code before applying this: older code labels every upload application/octet-stream.
update storage.buckets
   set allowed_mime_types = array[
     'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
     'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
     'application/pdf'
   ]
 where id = 'engagement-files';
