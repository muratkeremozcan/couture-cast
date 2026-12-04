#include <node_api.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

/* Public C ABI of the private libvips shipped with the locked Sharp package.
 * Keep the loader and this addon on that same library, including in the image. */
typedef struct VipsImage VipsImage;
int vips_init(const char *name);
int vips_pngload_buffer(void *data, size_t length, VipsImage **out, ...);
int vips_jpegload_buffer(void *data, size_t length, VipsImage **out, ...);
int vips_stats(VipsImage *image, VipsImage **out, ...);
int vips_getpoint(VipsImage *image, double **out, int *bands, int x, int y, ...);
int vips_image_get_width(const VipsImage *image);
int vips_image_get_height(const VipsImage *image);
int vips_image_get_bands(const VipsImage *image);
int vips_image_get_format(const VipsImage *image);
int vips_image_get_interpretation(const VipsImage *image);
uintptr_t vips_image_get_typeof(const VipsImage *image, const char *name);
void vips_error_clear(void);
void vips_thread_shutdown(void);
void g_object_unref(void *object);
void g_free(void *pointer);

enum {
  VIPS_ACCESS_SEQUENTIAL = 1,
  VIPS_FAIL_ON_ERROR = 2,
  VIPS_FORMAT_UCHAR = 0,
  VIPS_INTERPRETATION_SRGB = 22,
  STATS_MEAN_COLUMN = 4,
  MAX_IMAGE_DIMENSION = 4096,
  MAX_IMAGE_BYTES = 10 * 1024 * 1024
};

typedef int (*load_image)(void *, size_t, VipsImage **, ...);

typedef struct {
  napi_async_work work;
  napi_deferred promise;
  napi_ref buffer;
  void *data;
  size_t length;
  load_image load;
  bool succeeded;
  double means[3];
} color_request;

static bool is_supported(const VipsImage *image) {
  const int width = vips_image_get_width(image);
  const int height = vips_image_get_height(image);
  const int bands = vips_image_get_bands(image);
  return width > 0 && width <= MAX_IMAGE_DIMENSION &&
         height > 0 && height <= MAX_IMAGE_DIMENSION &&
         (bands == 3 || bands == 4) &&
         vips_image_get_format(image) == VIPS_FORMAT_UCHAR &&
         vips_image_get_interpretation(image) == VIPS_INTERPRETATION_SRGB &&
         vips_image_get_typeof(image, "icc-profile-data") == 0;
}

static bool get_channel_means(VipsImage *stats, double means[3]) {
  for (int channel = 0; channel < 3; channel++) {
    double *point = NULL;
    int bands = 0;
    const int result = vips_getpoint(stats, &point, &bands, STATS_MEAN_COLUMN,
                                    channel + 1, NULL);
    const bool valid = result == 0 && point != NULL && bands == 1;
    if (valid) means[channel] = point[0];
    g_free(point);
    if (!valid) return false;
  }
  return true;
}

static void execute(napi_env env, void *data) {
  (void)env;
  color_request *request = data;
  VipsImage *image = NULL;
  VipsImage *stats = NULL;
  /* vips_stats reduces sequential bands into a tiny matrix without emitting pixel buffers. */
  request->succeeded =
      request->load(request->data, request->length, &image, "access",
                    VIPS_ACCESS_SEQUENTIAL, "fail_on", VIPS_FAIL_ON_ERROR, NULL) == 0 &&
      image != NULL && is_supported(image) && vips_stats(image, &stats, NULL) == 0 &&
      stats != NULL && get_channel_means(stats, request->means);
  if (stats) g_object_unref(stats);
  if (image) g_object_unref(image);
  vips_error_clear();
  vips_thread_shutdown();
}

static void dispose(napi_env env, color_request *request) {
  if (request->buffer) napi_delete_reference(env, request->buffer);
  if (request->work) napi_delete_async_work(env, request->work);
  free(request);
}

static bool make_result(napi_env env, const double means[3], napi_value *out) {
  if (napi_create_array_with_length(env, 3, out) != napi_ok) return false;
  for (uint32_t channel = 0; channel < 3; channel++) {
    napi_value number;
    if (napi_create_double(env, means[channel], &number) != napi_ok ||
        napi_set_element(env, *out, channel, number) != napi_ok) return false;
  }
  return true;
}

static void complete(napi_env env, napi_status status, void *data) {
  color_request *request = data;
  napi_value value;
  if (status == napi_ok && request->succeeded && make_result(env, request->means, &value)) {
    napi_resolve_deferred(env, request->promise, value);
  } else {
    napi_value message;
    if (napi_create_string_utf8(env, "Could not read wardrobe image channel means",
                               NAPI_AUTO_LENGTH, &message) == napi_ok &&
        napi_create_error(env, NULL, message, &value) == napi_ok) {
      napi_reject_deferred(env, request->promise, value);
    }
  }
  dispose(env, request);
}

static napi_value read_channel_means(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2];
  bool is_buffer;
  void *data;
  size_t length;
  char format[5];
  size_t format_length;
  if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != 2 ||
      napi_is_buffer(env, args[0], &is_buffer) != napi_ok || !is_buffer ||
      napi_get_buffer_info(env, args[0], &data, &length) != napi_ok ||
      length == 0 || length > MAX_IMAGE_BYTES ||
      napi_get_value_string_utf8(env, args[1], NULL, 0, &format_length) != napi_ok ||
      format_length >= sizeof(format) ||
      napi_get_value_string_utf8(env, args[1], format, sizeof(format), NULL) != napi_ok) {
    napi_throw_type_error(env, NULL, "Expected bounded wardrobe image bytes and format");
    return NULL;
  }

  load_image load;
  if (format_length == 3 && strcmp(format, "png") == 0) {
    load = vips_pngload_buffer;
  } else if (format_length == 4 && strcmp(format, "jpeg") == 0) {
    load = vips_jpegload_buffer;
  } else {
    napi_throw_type_error(env, NULL, "Expected a PNG or JPEG wardrobe image");
    return NULL;
  }

  color_request *request = calloc(1, sizeof(*request));
  if (request == NULL) {
    napi_throw_error(env, NULL, "Could not allocate wardrobe image request");
    return NULL;
  }
  request->data = data;
  request->length = length;
  request->load = load;
  napi_value name;
  napi_value promise;
  /* The caller owns the immutable input; the reference keeps it alive until native work ends. */
  if (napi_create_reference(env, args[0], 1, &request->buffer) != napi_ok ||
      napi_create_string_utf8(env, "wardrobeChannelMeans", NAPI_AUTO_LENGTH, &name) != napi_ok ||
      napi_create_promise(env, &request->promise, &promise) != napi_ok ||
      napi_create_async_work(env, NULL, name, execute, complete, request, &request->work) != napi_ok ||
      napi_queue_async_work(env, request->work) != napi_ok) {
    dispose(env, request);
    napi_throw_error(env, NULL, "Could not queue wardrobe image request");
    return NULL;
  }
  return promise;
}

NAPI_MODULE_INIT() {
  napi_value read;
  if (vips_init("wardrobe-channel-means") != 0 ||
      napi_create_function(env, "readChannelMeans", NAPI_AUTO_LENGTH,
                           read_channel_means, NULL, &read) != napi_ok ||
      napi_set_named_property(env, exports, "readChannelMeans", read) != napi_ok) {
    napi_throw_error(env, NULL, "Could not initialize wardrobe image channel means");
    return NULL;
  }
  return exports;
}
