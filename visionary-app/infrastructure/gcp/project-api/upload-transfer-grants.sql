-- Apply together with the separately reviewed intent grants for the private project role.
GRANT SELECT, UPDATE(state,revision,"bytesReceived",digest,"sniffedType","rejectionReason") ON product.file_uploads TO PROJECT_ROLE;
GRANT SELECT, INSERT("uploadId","offset",size,digest,"objectName"), UPDATE(generation) ON product.file_upload_chunks TO PROJECT_ROLE;
